/** Importing this registers every built-in domain. To add a subject, add a file here. */
import './types/math.ts'; import './types/general.ts'; import './types/learning.ts'; import './types/physics.ts'; import './types/computing.ts'; import './types/matter.ts'; import './types/arts.ts'; import './types/exchange.ts';
export * from './ir.ts'; export { Board, OpError } from './board.ts'; export { allTypes, typeOf, defineType } from './types.ts';
