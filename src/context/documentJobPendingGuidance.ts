import { type ModelLocale, getModelLocale } from '../i18n/modelLocale'
import { L } from '../i18n/modelText'
export const DOCUMENT_JOB_PRODUCTION_GUIDANCE = (
  locale: ModelLocale = getModelLocale(),
) =>
  L(
    {
      ko: '`produce_format_reuse`는 호출할 때 저장 승인을 따로 받으므로 초안 확인을 묻지 않고 이어서 호출합니다.',
      en: `Call \`produce_format_reuse\` next without asking to review the draft; save approval is requested separately when it runs.`,
    },
    locale,
  )

export const DOCUMENT_JOB_OUTPUT_NAME_GUIDANCE = (
  locale: ModelLocale = getModelLocale(),
) =>
  L(
    {
      ko: 'nextStep의 draft_path·output_path는 준비 때 정해진 값입니다. 사용자가 요청한 새 문서 이름과 다르면 두 경로의 파일 이름을 그 이름으로 바꿔 쓰고, 사용자가 저장할 폴더를 말했으면 output_path의 폴더도 바꿔 쓰세요(초안 폴더·확장자·job_id는 그대로).',
      en: `The draft_path and output_path in nextStep were chosen during preparation. If their filename differs from the new document name requested by the user, change it in both paths; if the user named a folder to save in, change the folder of output_path as well (keep the draft folder, extensions and job_id).`,
    },
    locale,
  )

export const DOCUMENT_JOB_OUTPUT_FOLDER_GUIDANCE = (
  locale: ModelLocale = getModelLocale(),
) =>
  L(
    {
      ko: '사용자가 저장할 폴더를 말했으면 output_path의 폴더를 그 폴더로 바꿉니다.',
      en: `If the user named a folder to save in, change the folder of output_path to it.`,
    },
    locale,
  )
