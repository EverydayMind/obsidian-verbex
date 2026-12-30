export type Condition = { field: string; op: string; value?: string }
export type QueryArgs = {
  folder?: string
  path?: string
  where: Condition[]
  text?: string
  group_by?: string
  split_by?: string
  numeric_field?: string
  group_date?: string
  sort_by: string
  order: string
  fields: string[]
  limit: number
  offset: number
  status: string
  as_of?: string
  due_from?: string
  due_before?: string
  shorthand: { field: string; op: string }[]
}
