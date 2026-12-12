/**
 * The OTHER logins kept on this phone — a parent with children in two schools has one parent account per
 * school and switches between them in the app (Switch profile). The signed-in login stays where it always was
 * (secureStorage.ts); this list holds the rest.
 *
 *   - tokens live in the keychain (encrypted), like the signed-in login's;
 *   - a short summary of each account's children (names and classes — what the Switch profile sheet lists)
 *     lives in AsyncStorage: it is shown before that account is opened, and is refreshed every time it is.
 */
import * as Keychain from 'react-native-keychain';
import AsyncStorage from '@react-native-async-storage/async-storage';

const SERVICE = 'scoms.student.accounts';
const childrenKey = (userId: string) => `scoms.accountChildren.${userId}`;

export interface SavedAccount {
  userId: string;
  role: string;
  /** the parent's (or student's) name, as the app shows it */
  name: string;
  institutionName: string | null;
  accessToken: string;
  refreshToken: string;
}

export interface ChildSummary {
  id: string;
  name: string;
  classLabel: string;
}

export async function getSavedAccounts(): Promise<SavedAccount[]> {
  try {
    const result = await Keychain.getGenericPassword({ service: SERVICE });
    if (!result) return [];
    const list = JSON.parse(result.password);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function setSavedAccounts(list: SavedAccount[]): Promise<void> {
  if (!list.length) {
    await Keychain.resetGenericPassword({ service: SERVICE });
    return;
  }
  await Keychain.setGenericPassword('accounts', JSON.stringify(list), { service: SERVICE });
}

/** puts `account` in the list (replacing an older copy of the same login) */
export function withAccount(list: SavedAccount[], account: SavedAccount): SavedAccount[] {
  return [...list.filter((a) => a.userId !== account.userId), account];
}

export async function rememberChildren(userId: string, children: ChildSummary[]): Promise<void> {
  await AsyncStorage.setItem(childrenKey(userId), JSON.stringify(children)).catch(() => {});
}

export async function getRememberedChildren(userId: string): Promise<ChildSummary[]> {
  try {
    const raw = await AsyncStorage.getItem(childrenKey(userId));
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function forgetChildren(userId: string): Promise<void> {
  await AsyncStorage.removeItem(childrenKey(userId)).catch(() => {});
}
