import { app } from 'electron'
import type {
  QuitAndInstallAdmission,
  InstallReadiness
} from '../../../shared/updater/update-status-types'
import { updaterCodedMessage } from '../../../shared/updater/updater-failure-copy'
import { getInstallKind } from '../../distribution/install-kind'
import type { UpdateInstallTrigger } from '../lifecycle/updater-state'
import {
  freezeWindowListForInstaller,
  releaseSessionsForInstaller
} from '../lifecycle/updater-installer-session-release'
import { spawnDetachedPowerShell, writePortableApplyScript } from './portable-download'
import { UpdaterDistribution } from './updater-distribution'

/** Applies staged portable updates on restart; Scoop installs stay externally managed. */
export abstract class UpdaterPortableInstall extends UpdaterDistribution {
  protected override quitAndInstall(
    trigger: UpdateInstallTrigger,
    isCurrentTeamRestart?: () => boolean
  ): QuitAndInstallAdmission {
    if (!this.isDistributionManaged()) {
      return super.quitAndInstall(trigger, isCurrentTeamRestart)
    }
    if (getInstallKind() === 'scoop') {
      return { accepted: false, reason: 'unsupported-install' }
    }
    return super.quitAndInstall(trigger, isCurrentTeamRestart)
  }

  override getInstallReadiness(expectedVersion?: string): InstallReadiness {
    if (this.isDistributionManaged() && getInstallKind() === 'scoop') {
      return { ok: false, reason: 'unsupported-install' }
    }
    return super.getInstallReadiness(expectedVersion)
  }

  protected override async performQuitAndInstall(
    trigger: UpdateInstallTrigger,
    isCurrentTeamRestart?: () => boolean
  ): Promise<void> {
    if (getInstallKind() !== 'portable') {
      await super.performQuitAndInstall(trigger, isCurrentTeamRestart)
      return
    }
    if (this.quitAndInstallInProgress) {
      return
    }
    if (this.pendingQuitAndInstallTimer) {
      clearTimeout(this.pendingQuitAndInstallTimer)
      this.pendingQuitAndInstallTimer = null
    }
    const pendingVersion = this.getPendingInstallVersion()
    const canProceed = (): boolean => {
      if (isCurrentTeamRestart && !isCurrentTeamRestart()) {
        this.cancelAutomaticInstall(pendingVersion)
        this.sendToMainWindow('updater:quitAndInstallAborted')
        return false
      }
      return this.canProceedWithInstall(pendingVersion, trigger)
    }
    const staged = this.stagedPortableUpdate
    if (!staged || staged.version !== pendingVersion) {
      this.sendInstallFailureStatus({
        state: 'error',
        version: pendingVersion,
        retryable: true,
        ...updaterCodedMessage('portableUpdateNotStaged')
      })
      this.sendToMainWindow('updater:quitAndInstallAborted')
      return
    }
    if (!canProceed()) {
      return
    }
    this.finishActiveUpdateCheckAttempt()
    this.clearBackgroundCheckLaunchPending()
    this.quitAndInstallInProgress = true
    this.quittingForUpdate = true
    try {
      this.sendStatus(
        { state: 'downloaded', version: pendingVersion, installing: true },
        { force: true }
      )
      await this.runBeforeUpdateQuitCleanup()
      if (trigger !== 'manual' && !(await this.prepareRendererForInstall(pendingVersion))) {
        return
      }
      if (!canProceed()) {
        return
      }
      freezeWindowListForInstaller()
      const scriptPath = await writePortableApplyScript({
        version: pendingVersion,
        stagingDir: staged.stagingDir
      })
      spawnDetachedPowerShell(scriptPath)
      releaseSessionsForInstaller()
      this.commitInFlightInstall()
      setImmediate(() => app.quit())
    } catch {
      if (this.updateInstallCommitted) {
        return
      }
      this.resetQuitForUpdateState()
      this.sendInstallFailureStatus({
        state: 'error',
        version: pendingVersion,
        retryAction: 'install',
        retryable: true,
        ...updaterCodedMessage('portableUpdateApplyFailed')
      })
    }
  }
}
