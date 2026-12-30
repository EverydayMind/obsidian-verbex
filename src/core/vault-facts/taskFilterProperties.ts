import { common } from './noteQuerySchema'
import { taskDueSchema } from './taskDueSchema'

export const taskFilterProperties = {
  ...common,
  ...taskDueSchema,
  path: {
    type: 'string',
    description: 'A single note path. Cannot be combined with folder.',
  },
  text: {
    type: 'string',
    maxLength: 200,
    description:
      'Literal, case-insensitive phrase that must appear in the task line.',
  },
  status: {
    type: 'string',
    enum: ['open', 'done', 'all'],
    description: 'open (default), done or all.',
  },
  as_of: {
    type: 'string',
    description: 'Day count reference, YYYY-MM-DD. Defaults to local today.',
  },
}
