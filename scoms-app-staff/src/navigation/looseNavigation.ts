/**
 * With ~30 screens in the navigators, TypeScript can no longer resolve navigate()'s overloads for
 * a *union* of screen names (it fails with "No overload matches this call"). Every name passed
 * through here comes from the typed moduleRegistry (ModuleScreenName), so the loosely-typed call
 * is safe. Literal calls like navigation.navigate('Profile') stay fully typed — don't route those here.
 */
export interface LooseNavigation {
  navigate: (name: string, params?: { screen: string }) => void;
}

export const loose = (navigation: unknown): LooseNavigation => navigation as LooseNavigation;
