import React from 'react';
import MaterialIcon from 'react-native-vector-icons/MaterialIcons';
import CommunityIcon from 'react-native-vector-icons/MaterialCommunityIcons';

/**
 * Bottom-bar icons, Instagram style: a thin outline icon when the tab is not selected and the
 * filled version when it is. The module lists name their icons in MaterialIcons, which has no
 * outline set, so each name maps to an [outline, filled] pair from MaterialCommunityIcons
 * (both fonts are linked by fonts.gradle). A name not listed here shows the MaterialIcons glyph.
 */
const PAIRS: Record<string, [string, string]> = {
  home: ['home-outline', 'home'],
  'grid-view': ['view-grid-outline', 'view-grid'],
  'assignment-turned-in': ['clipboard-check-outline', 'clipboard-check'],
  'calendar-today': ['calendar-blank-outline', 'calendar-blank'],
  'menu-book': ['book-open-page-variant-outline', 'book-open-page-variant'],
  'account-balance-wallet': ['wallet-outline', 'wallet'],
  assignment: ['clipboard-text-outline', 'clipboard-text'],
  'card-membership': ['card-account-details-outline', 'card-account-details'],
  'event-available': ['calendar-check-outline', 'calendar-check'],
  campaign: ['bullhorn-outline', 'bullhorn'],
  'calendar-month': ['calendar-month-outline', 'calendar-month'],
  'library-books': ['book-multiple-outline', 'book-multiple'],
  'directions-bus': ['bus-side', 'bus'],
  'photo-library': ['image-multiple-outline', 'image-multiple'],
  badge: ['badge-account-outline', 'badge-account'],
  'emoji-events': ['trophy-outline', 'trophy'],
  folder: ['folder-outline', 'folder'],
  'workspace-premium': ['certificate-outline', 'certificate'],
  'local-library': ['book-education-outline', 'book-education'],
  hotel: ['bed-outline', 'bed'],
  event: ['calendar-star', 'calendar-star'],
  chat: ['chat-outline', 'chat'],
  feedback: ['message-alert-outline', 'message-alert'],
  work: ['briefcase-outline', 'briefcase'],
  gavel: ['gavel', 'gavel'],
  favorite: ['heart-outline', 'heart'],
  forum: ['forum-outline', 'forum'],
  'how-to-reg': ['account-check-outline', 'account-check'],
  'edit-note': ['note-edit-outline', 'note-edit'],
  apartment: ['office-building-outline', 'office-building'],
  'fact-check': ['clipboard-check-multiple-outline', 'clipboard-check-multiple'],
  'receipt-long': ['file-document-outline', 'file-document'],
  rule: ['format-list-checks', 'format-list-checks'],
  'warning-amber': ['alert-outline', 'alert'],
  quiz: ['help-circle-outline', 'help-circle'],
  'card-giftcard': ['gift-outline', 'gift'],
  build: ['wrench-outline', 'wrench'],
  approval: ['check-decagram-outline', 'check-decagram'],
  'event-note': ['calendar-text-outline', 'calendar-text'],
  science: ['flask-outline', 'flask'],
  'assignment-ind': ['account-box-outline', 'account-box'],
  sms: ['message-text-outline', 'message-text'],
  videocam: ['video-outline', 'video'],
};

/** `tabBarIcon` for a tab whose module icon is `name` (a MaterialIcons name). */
export const tabIcon = (name: string) =>
  function TabIcon({ focused, color, size }: { focused: boolean; color: string; size: number }) {
    const pair = PAIRS[name];
    if (!pair) return <MaterialIcon name={name} color={color} size={size} />;
    return <CommunityIcon name={focused ? pair[1] : pair[0]} color={color} size={size} />;
  };
