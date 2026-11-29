/**
 * Imported FIRST in each portal's main.jsx: it runs before the app's other modules are evaluated, so a sign-in that
 * was "this browser only" is already gone by the time anything reads the stored token.
 * (See rememberSession.mjs.)
 */
import { enforceSessionScope } from './rememberSession.mjs';

enforceSessionScope();
