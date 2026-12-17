import { L } from '../../i18n/modelText'

export const connectorAborted = () =>
  L({ ko: '커넥터 호출이 취소되었습니다.', en: 'Connector call aborted.' })
export const connectorNotApproved = () =>
  L({
    ko: '이번 턴에 커넥터가 승인되지 않았습니다.',
    en: 'Connector is not approved in this turn snapshot.',
  })
export const connectorBusy = () =>
  L({
    ko: '이전 커넥터 호출이 아직 실행 중입니다.',
    en: 'Previous connector call is still running.',
  })
export const vaultFileUnavailable = (path: string) =>
  L({
    ko: `볼트 파일을 사용할 수 없습니다: ${path}`,
    en: `Vault file unavailable: ${path}`,
  })
export const connectorApprovalMissing = () =>
  L({ ko: '커넥터 승인이 없습니다.', en: 'Connector approval missing.' })
export const connectorChangedBeforeInvocation = () =>
  L({
    ko: '호출 전에 커넥터가 바뀌었습니다.',
    en: 'Connector changed before invocation.',
  })
export const connectorChangedAtInvocation = () =>
  L({
    ko: '호출 경계에서 커넥터가 바뀌었습니다.',
    en: 'Connector changed at invocation boundary.',
  })
export const connectorTimedOut = () =>
  L({
    ko: '커넥터 시간이 초과되었습니다. 대상 호출은 아직 실행 중일 수 있습니다.',
    en: 'Connector timeout; target call may still be running.',
  })
export const connectorAbortedWhileRunning = () =>
  L({
    ko: '커넥터 호출이 취소되었습니다. 대상 호출은 아직 실행 중일 수 있습니다.',
    en: 'Connector call aborted; target call may still be running.',
  })
export const connectorResultDiscarded = () =>
  L({
    ko: '취소 후 커넥터 결과를 버렸습니다.',
    en: 'Connector result discarded after abort.',
  })
export const connectorCallFailed = () =>
  L({ ko: '커넥터 호출에 실패했습니다.', en: 'Connector call failed.' })
