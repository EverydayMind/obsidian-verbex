import { L } from '../i18n/modelText'

import type { NameIssue } from './newFileName'

export function fileNameIssueText(issue: NameIssue, model: boolean): string {
  const segment = `\`${issue.segment}\``
  if (issue.characters.length) {
    const characters = issue.characters
      .map((character) => `\`${character}\``)
      .join(', ')
    return model
      ? L({
          ko: `새 파일 이름 ${segment}에 Windows와 Obsidian이 파일 이름에 쓸 수 없는 글자 ${characters}가 있어 쓰지 않았습니다(볼트는 바뀌지 않았습니다).`,
          en: `Not written: the new file name ${segment} contains ${characters}, which Windows and Obsidian cannot use in file names (the vault was not changed).`,
        })
      : L({
          ko: `새 파일 이름 ${segment}에 Windows와 Obsidian이 파일 이름에 쓸 수 없는 글자 ${characters}가 있습니다.`,
          en: `The new file name ${segment} contains ${characters}, which Windows and Obsidian cannot use in file names.`,
        })
  }
  if (issue.reasons.includes('trailing'))
    return model
      ? L({
          ko: `새 파일 이름 ${segment} 끝에 점이나 공백이 있어 쓰지 않았습니다(볼트는 바뀌지 않았습니다).`,
          en: `Not written: the new file name ${segment} ends with a dot or space (the vault was not changed).`,
        })
      : L({
          ko: `새 파일 이름 ${segment} 끝에 점이나 공백이 있습니다.`,
          en: `The new file name ${segment} ends with a dot or space.`,
        })
  return model
    ? L({
        ko: `새 파일 이름 ${segment}은 Windows 예약 이름이어서 쓰지 않았습니다(볼트는 바뀌지 않았습니다).`,
        en: `Not written: the new file name ${segment} is a reserved Windows name (the vault was not changed).`,
      })
    : L({
        ko: `새 파일 이름 ${segment}은 Windows 예약 이름입니다.`,
        en: `The new file name ${segment} is a reserved Windows name.`,
      })
}

export function newFileNameFailure(issue: NameIssue): string {
  const message = fileNameIssueText(issue, true)
  const suggestion = issue.suggestion
  return suggestion
    ? message +
        L({
          ko: ` 이 경로로 다시 부르세요: \`${suggestion}\`. 사용자가 정한 이름이었다면 답에서 바꾼 이름을 알리세요.`,
          en: ` Call again with this path: \`${suggestion}\`. If the user chose the name, tell them about the new name in your answer.`,
        })
    : message
}
