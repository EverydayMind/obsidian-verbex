import { sealScope } from './sealScope'

/** Evaluated in the worker before the engine is loaded, which needs nothing of it. */
sealScope(self)
