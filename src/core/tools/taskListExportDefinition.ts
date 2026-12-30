import { tool } from './toolHelper'

const string = { type: 'string' }

export const TASK_LIST_EXPORT_DEFINITION = tool(
  'export_task_list',
  'Save every matching task as a table in a new note, in one call. Takes the filters of list_tasks. Dates are YYYY-MM-DD. sort_by: folder (default, then due date) or due.',
  {
    folder: string,
    path: string,
    where: {
      type: 'array',
      items: {
        type: 'object',
        properties: { field: string, op: string, value: string },
        required: ['field', 'op'],
      },
    },
    text: string,
    status: { type: 'string', enum: ['open', 'done', 'all'] },
    due_from: string,
    due_before: string,
    as_of: string,
    sort_by: { type: 'string', enum: ['folder', 'due'] },
    new_path: string,
  },
)
