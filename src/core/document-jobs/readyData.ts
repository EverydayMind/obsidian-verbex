import type { JsonObject } from '../../provider/interop/protocol'
import type { Binding, ProfileMachine } from '../report-style/types'

import type { FixedCopy } from './decompose/fixedCopy'
import type {
  Decomposition,
  TemplateBinding,
} from './decompose/jobDecomposition'

export type ReadyData = {
  /** Transient approval facts. Expose only counts through explicit projections. */
  fixedCopy?: FixedCopy
  sampleVerificationUnavailable?: string
  decomposition?: Decomposition
  template?: TemplateBinding
  bundle: JsonObject
  draftContract: JsonObject
  rolePrefixes?: Record<string, string>
  /** Marks that the sample's own text carries after such a prefix. */
  roleMarks?: Record<string, string[]>
  machine: ProfileMachine | null
  descriptorDigest: string
  policyRevision: number
  draftPath: string
  outputPath: string
  outputRenamed?: { requested: string; used: string }
  selectedOption?: string
  chosenBy?: 'rule' | 'user' | 'model'
  droppedBindings: Binding[]
}
