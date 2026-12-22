import { translate } from '@/i18n/i18n'
import { UPDATER_FAILURE_COPY } from '../../../../shared/updater/updater-failure-copy'

export type DistributionFailureCode =
  | 'scoopUpdateManaged'
  | 'portableUpdateUnreachable'
  | 'portableUpdateHashMismatch'
  | 'portableUpdateArchiveInvalid'
  | 'portableUpdateNotStaged'
  | 'portableUpdateApplyFailed'

/** Failure copy for portable and Scoop installs; spread into the updater message table. */
export const DISTRIBUTION_FAILURE_COPY: Record<DistributionFailureCode, () => string> = {
  scoopUpdateManaged: () =>
    translate('updates.failure.scoopUpdateManaged', UPDATER_FAILURE_COPY.scoopUpdateManaged),
  portableUpdateUnreachable: () =>
    translate(
      'updates.failure.portableUpdateUnreachable',
      UPDATER_FAILURE_COPY.portableUpdateUnreachable
    ),
  portableUpdateHashMismatch: () =>
    translate(
      'updates.failure.portableUpdateHashMismatch',
      UPDATER_FAILURE_COPY.portableUpdateHashMismatch
    ),
  portableUpdateArchiveInvalid: () =>
    translate(
      'updates.failure.portableUpdateArchiveInvalid',
      UPDATER_FAILURE_COPY.portableUpdateArchiveInvalid
    ),
  portableUpdateNotStaged: () =>
    translate(
      'updates.failure.portableUpdateNotStaged',
      UPDATER_FAILURE_COPY.portableUpdateNotStaged
    ),
  portableUpdateApplyFailed: () =>
    translate(
      'updates.failure.portableUpdateApplyFailed',
      UPDATER_FAILURE_COPY.portableUpdateApplyFailed
    )
}
