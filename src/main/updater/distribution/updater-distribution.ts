import { app } from 'electron'
import type { UpdateCheckOptions, UpdateStatus } from '../../../shared/updater/update-status-types'
import { updaterCodedMessage } from '../../../shared/updater/updater-failure-copy'
import { getInstallKind, isPortableDistribution } from '../../distribution/install-kind'
import { UpdaterDownloadInstall } from '../lifecycle/updater-download-install'
import {
  AUTO_UPDATE_CHECK_INTERVAL_MS,
  AUTO_UPDATE_RETRY_INTERVAL_MS
} from '../lifecycle/updater-state'
import { compareVersions } from '../releases/updater-fallback'
import { downloadAndStagePortableUpdate, fetchLatestPortableRelease } from './portable-download'
import { PortableUpdateError, portableReleaseUrls } from './portable-release'

export type StagedPortableUpdate = {
  version: string
  stagingDir: string
}

/** Portable and Scoop installs check iceblyte/portable-releases instead of electron-updater. */
export abstract class UpdaterDistribution extends UpdaterDownloadInstall {
  private distributionCheckInFlight = false
  private distributionDownloadActive = false
  protected stagedPortableUpdate: StagedPortableUpdate | null = null

  protected isDistributionManaged(): boolean {
    return isPortableDistribution(getInstallKind())
  }

  protected initializeDistributionUpdater(options?: {
    lastUpdateCheckAt?: number | null
    forceImmediate?: boolean
  }): void {
    this.autoUpdaterInitialized = true
    this.startAutomaticUpdateMonitors(options)
  }

  protected override async checkForUpdateNudge(): Promise<void> {
    if (this.isDistributionManaged()) {
      return
    }
    await super.checkForUpdateNudge()
  }

  protected override runBackgroundUpdateCheck(
    nudgeId: string | null = this.getPersistedPendingUpdateNudgeId()
  ): boolean {
    if (!this.isDistributionManaged()) {
      return super.runBackgroundUpdateCheck(nudgeId)
    }
    if (!this.areBackgroundUpdateChecksEnabled()) {
      return false
    }
    if (
      this.pendingQuitAndInstallTimer ||
      this.quitAndInstallInProgress ||
      this.distributionCheckInFlight ||
      this.currentStatus.state === 'checking' ||
      this.currentStatus.state === 'downloading' ||
      this.currentStatus.state === 'downloaded'
    ) {
      return false
    }
    if (!app.isPackaged) {
      this.sendStatus({ state: 'not-available' })
      return false
    }
    this.backgroundCheckLaunchPending = true
    this.backgroundCheckPromotedToUserInitiated = false
    this.activeUpdateNudgeId = nudgeId
    void this.runDistributionCheck(false)
    return true
  }

  protected override checkForUpdatesFromMenu(options?: UpdateCheckOptions): void {
    if (!this.isDistributionManaged()) {
      super.checkForUpdatesFromMenu(options)
      return
    }
    if (
      this.pendingQuitAndInstallTimer ||
      this.quitAndInstallInProgress ||
      this.currentStatus.state === 'downloading'
    ) {
      return
    }
    void this.runDistributionCheck(true)
  }

  private async runDistributionCheck(userInitiated: boolean): Promise<void> {
    if (this.distributionCheckInFlight) {
      if (userInitiated) {
        this.backgroundCheckPromotedToUserInitiated = true
      }
      return
    }
    if (!app.isPackaged) {
      this.sendStatus({ state: 'not-available', userInitiated: userInitiated || undefined })
      return
    }
    this.distributionCheckInFlight = true
    this.backgroundCheckLaunchPending = false
    this.userInitiatedCheck = userInitiated
    this.activeUpdateNudgeId = null
    this.sendStatus({ state: 'checking', userInitiated: userInitiated || undefined })
    try {
      const kind = getInstallKind()
      const currentVersion = app.getVersion()
      const latest = await fetchLatestPortableRelease()
      if (compareVersions(latest.version, currentVersion) <= 0) {
        this.clearAvailableUpdateContext()
        this.recordCompletedUpdateCheck()
        this.sendStatus({ state: 'not-available', userInitiated: userInitiated || undefined })
        if (!userInitiated) {
          this.scheduleAutomaticUpdateCheck(AUTO_UPDATE_CHECK_INTERVAL_MS)
        }
        return
      }
      const urls = portableReleaseUrls(latest.version)
      this.availableVersion = latest.version
      this.availableReleaseUrl = urls.releaseUrl
      this.recordCompletedUpdateCheck()
      const status: UpdateStatus = {
        state: 'available',
        version: latest.version,
        releaseUrl: urls.releaseUrl,
        changelog: null,
        ...(kind === 'scoop' ? { externallyManaged: true, managedBy: 'scoop' as const } : {})
      }
      this.sendStatus(status)
      if (!userInitiated) {
        this.scheduleAutomaticUpdateCheck(AUTO_UPDATE_CHECK_INTERVAL_MS)
      }
    } catch (error) {
      const coded =
        error instanceof PortableUpdateError
          ? updaterCodedMessage(error.code)
          : updaterCodedMessage('portableUpdateUnreachable')
      this.clearAvailableUpdateContext()
      this.sendStatus({
        state: 'error',
        ...coded,
        userInitiated: userInitiated || undefined
      })
      if (!userInitiated) {
        this.scheduleAutomaticUpdateCheck(AUTO_UPDATE_RETRY_INTERVAL_MS)
      }
    } finally {
      this.distributionCheckInFlight = false
      this.userInitiatedCheck = false
      this.backgroundCheckLaunchPending = false
      this.backgroundCheckPromotedToUserInitiated = false
    }
  }

  protected override downloadUpdate(automatic = false): void {
    if (!this.isDistributionManaged()) {
      super.downloadUpdate(automatic)
      return
    }
    if (getInstallKind() === 'scoop') {
      this.sendErrorStatus(updaterCodedMessage('scoopUpdateManaged'), true)
      return
    }
    if (
      this.distributionDownloadActive ||
      this.pendingQuitAndInstallTimer ||
      this.quitAndInstallInProgress
    ) {
      return
    }
    if (this.currentStatus.state !== 'available') {
      return
    }
    const version = this.currentStatus.version
    if (compareVersions(version, app.getVersion()) <= 0) {
      return
    }
    this.distributionDownloadActive = true
    this.downloadInFlight = true
    this.stagedPortableUpdate = null
    this.sendStatus({ state: 'downloading', percent: 0, version })
    void (async () => {
      try {
        const stagingDir = await downloadAndStagePortableUpdate(version, (percent) => {
          if (this.distributionDownloadActive) {
            this.sendStatus({
              state: 'downloading',
              percent: Math.max(0, Math.min(100, Math.round(percent))),
              version
            })
          }
        })
        if (!this.distributionDownloadActive) {
          return
        }
        this.stagedPortableUpdate = { version, stagingDir }
        this.distributionDownloadActive = false
        this.downloadInFlight = false
        this.sendStatus({
          state: 'downloaded',
          version,
          releaseUrl: this.availableReleaseUrl ?? undefined
        })
      } catch (error) {
        this.distributionDownloadActive = false
        this.downloadInFlight = false
        const coded =
          error instanceof PortableUpdateError
            ? updaterCodedMessage(error.code)
            : updaterCodedMessage('portableUpdateUnreachable')
        this.sendStatus({
          state: 'error',
          failurePhase: 'download',
          version,
          retryable: true,
          ...coded
        })
      }
    })()
  }
}
