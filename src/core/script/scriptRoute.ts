/**
 * Requests that work on numbers, tables or many lines get the script tool as
 * well. It is a wide net on purpose: whether a script is needed is for the
 * model to see, and a tool that is not in the request cannot be asked for.
 */
export const SCRIPT_ROUTE =
  /계산|산출|산정|환산|환율|정산|결산|집계|합계|총액|총합|합산|누계|누적|잔액|평균|중앙값|편차|상관|회귀|비율|비중|점유율|증감|증가율|감소율|추이|추세|순위|배분|안분|이자|세액|소득세|부가세|원천징수|수수료|단가|금액|대조|맞춰\s*(?:봐|보)|맞는지|어긋|불일치|이상치|중복|행마다|건마다|줄마다|연속|통계|지표|장부|전표|명세|거래\s*내역|지급\s*내역|데이터|정규식|\bcsv\b|\btsv\b|\bjson\b/i

export const ENGLISH_SCRIPT_ROUTE =
  /\b(?:calculat\w*|comput\w*|recalculat\w*|convert\w*|exchange rates?|reconcil\w*|mismatch\w*|discrepanc\w*|outliers?|duplicates?|sums?|totals?|averages?|median|deviation|correlat\w*|regression|ratios?|shares?|percent\w*|growth|trends?|rank\w*|allocat\w*|interest|tax(?:es)?|fees?|amounts?|balances?|running|cumulative|moving averages?|consecutive|every row|each row|rows?|statistics|indicators?|ledgers?|transactions?|datasets?|data|regex(?:es)?|csv|tsv|json)\b/i
