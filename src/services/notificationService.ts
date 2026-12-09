import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
import { apiRequest } from './api';
import { showIceMessage } from '../components/IceMessageCard';
import { getSocket } from './socket';

// Configure foreground push notification presentation handler
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => {
      return {
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      };
    },
  });
}

let registrationInFlight: Promise<string | null> | null = null;
export const GENERAL_NOTIFICATION_CHANNEL_ID = 'mconnect_general_v2';
export const COMMUNITY_NOTIFICATION_CHANNEL_ID = 'mconnect_messages_v2';
export const DOWNLOADS_NOTIFICATION_CHANNEL_ID = 'mconnect_downloads_v2';
// Android channel behavior is immutable after creation. Bump this when fixing
// sound/vibration so existing installs receive a channel with the new settings.
const LOGIN_NOTIFICATION_CHANNEL_ID = 'mconnect_login_v3';
const COMMUNITY_MESSAGE_CATEGORY = 'community_message';
const FORUM_LIVE_CATEGORY = 'forum_live';
export const DOWNLOAD_NOTIFICATION_CATEGORY = 'media_download_action';
let registrationEnabled = false;
let registrationRetryTimer: ReturnType<typeof setTimeout> | null = null;
let registrationRetryAttempt = 0;
let permissionPrompted = false;
let notificationPermissionRequest: Promise<boolean> | null = null;
const MAX_REGISTRATION_RETRY_DELAY_MS = 5 * 60 * 1000;
const PUSH_INSTALLATION_ID_KEY = 'mconnect_push_installation_id';
let communitySnapshotReceivedSubscription: Notifications.EventSubscription | null = null;

async function cacheCommunityNotificationSnapshot(notification: Notifications.Notification): Promise<void> {
  const rawSnapshot = (notification.request.content.data as any)?.communityMessageSnapshot;
  if (!rawSnapshot) return;

  try {
    const snapshot = typeof rawSnapshot === 'string' ? JSON.parse(rawSnapshot) : rawSnapshot;
    const { cacheCommunityMessageSnapshot } = await import('./offlineStorage');
    await cacheCommunityMessageSnapshot(snapshot);
  } catch (error) {
    console.warn('[Notifications]: Could not cache community push message:', error);
  }
}

export async function hydratePresentedCommunityNotificationSnapshots(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(presented.map((notification) => cacheCommunityNotificationSnapshot(notification)));
  } catch (error) {
    console.warn('[Notifications]: Could not hydrate messages from notifications:', error);
  }
}

async function getPushInstallationId(): Promise<string> {
  try {
    const existing = await SecureStore.getItemAsync(PUSH_INSTALLATION_ID_KEY);
    if (existing) return existing;
    const generated = `${Platform.OS}_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`;
    await SecureStore.setItemAsync(PUSH_INSTALLATION_ID_KEY, generated);
    return generated;
  } catch (_) {
    // Registration still works if secure storage is temporarily unavailable.
    return `${Platform.OS}_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`;
  }
}

function schedulePushRegistrationRetry() {
  if (!registrationEnabled || registrationRetryTimer) return;
  const delay = Math.min(5000 * (2 ** registrationRetryAttempt), MAX_REGISTRATION_RETRY_DELAY_MS);
  registrationRetryAttempt += 1;
  registrationRetryTimer = setTimeout(() => {
    registrationRetryTimer = null;
    void registerForPushNotificationsAsync();
  }, delay);
}

AppState.addEventListener('change', (state) => {
  if (state !== 'active' || !registrationEnabled) return;
  if (registrationRetryTimer) {
    clearTimeout(registrationRetryTimer);
    registrationRetryTimer = null;
  }
  void registerForPushNotificationsAsync();
});

async function configureNotificationCategories() {
  try {
    await Notifications.setNotificationCategoryAsync(FORUM_LIVE_CATEGORY, [
      {
        identifier: 'join_live',
        buttonTitle: '🔴 Join',
        options: { opensAppToForeground: true }
      }
    ]);
    if (Platform.OS !== 'android') return;
    await Notifications.setNotificationCategoryAsync(COMMUNITY_MESSAGE_CATEGORY, [
      {
        identifier: 'open_forum',
        buttonTitle: 'Open Forum',
        options: { opensAppToForeground: true }
      },
      {
        identifier: 'reply',
        buttonTitle: 'Reply',
        textInput: {
          submitButtonTitle: 'Send',
          placeholder: 'Reply to message...'
        },
        options: { opensAppToForeground: true }
      },
      {
        identifier: 'mark_read',
        buttonTitle: 'Mark as read',
        options: { opensAppToForeground: true }
      }
    ]);
    await Notifications.setNotificationCategoryAsync(DOWNLOAD_NOTIFICATION_CATEGORY, [
      {
        identifier: 'cancel_download_action',
        buttonTitle: 'Cancel',
        options: { opensAppToForeground: false }
      }
    ]);
  } catch (error) {
    console.warn('[Notifications]: Could not configure message actions:', error);
  }
}

async function ensureNotificationPermission(): Promise<boolean> {
  if (!notificationPermissionRequest) {
    notificationPermissionRequest = (async () => {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      if (existingStatus === 'granted') return true;
      if (permissionPrompted) {
        console.warn('[Notifications]: Notification permission is not granted.');
        return false;
      }
      permissionPrompted = true;
      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== 'granted') {
        console.warn('[Notifications]: Notification permission was denied.');
      }
      return status === 'granted';
    })().finally(() => {
      notificationPermissionRequest = null;
    });
  }
  return notificationPermissionRequest;
}

async function configureAndroidChannels() {
  if (Platform.OS !== 'android') return;
  const common = {
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#15803d',
    sound: 'default' as const,
    enableVibrate: true,
    showBadge: true,
  };
  await Promise.all([
    Notifications.setNotificationChannelAsync(GENERAL_NOTIFICATION_CHANNEL_ID, {
      ...common,
      name: 'MConnect Notifications',
    }),
    Notifications.setNotificationChannelAsync(COMMUNITY_NOTIFICATION_CHANNEL_ID, {
      ...common,
      name: 'MConnect Messages',
    }),
    Notifications.setNotificationChannelAsync(LOGIN_NOTIFICATION_CHANNEL_ID, {
      ...common,
      name: 'MConnect Sign-in Alerts',
    }),
    Notifications.setNotificationChannelAsync(DOWNLOADS_NOTIFICATION_CHANNEL_ID, {
      name: 'Media & File Downloads',
      importance: Notifications.AndroidImportance.LOW,
      vibrationPattern: [0],
      lightColor: '#22c55e',
      sound: null,
      enableVibrate: false,
      showBadge: false
    }),
  ]);
}

export async function registerForPushNotificationsAsync() {
  if (Platform.OS === 'web') return null;
  registrationEnabled = true;
  if (registrationInFlight) return registrationInFlight;
  registrationInFlight = registerPushToken();
  try {
    return await registrationInFlight;
  } finally {
    registrationInFlight = null;
    if (registrationEnabled) {
      if (lastPushRegistrationSucceeded) {
        registrationRetryAttempt = 0;
        if (registrationRetryTimer) {
          clearTimeout(registrationRetryTimer);
          registrationRetryTimer = null;
        }
      } else {
        schedulePushRegistrationRetry();
      }
    }
  }
}

let lastPushRegistrationSucceeded = false;

export function stopPushTokenRegistrationRetries() {
  registrationEnabled = false;
  registrationRetryAttempt = 0;
  lastPushRegistrationSucceeded = false;
  if (registrationRetryTimer) {
    clearTimeout(registrationRetryTimer);
    registrationRetryTimer = null;
  }
}

async function registerPushToken() {
  lastPushRegistrationSucceeded = false;
  if (Platform.OS === 'web') {
    return null;
  }

  try {
    await configureNotificationCategories();
    if (Platform.OS === 'android') {
      await configureAndroidChannels();
      await Notifications.setNotificationChannelAsync('academic', {
        name: 'MConnect Academic Approvals',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#15803d',
        sound: 'default',
        enableVibrate: true,
        showBadge: true,
      });
    }

    if (!await ensureNotificationPermission()) {
      console.log('[Notifications]: Permission not granted for push notifications.');
      return null;
    }

    const projectId = Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId || process.env.EXPO_PUBLIC_EAS_PROJECT_ID;

    let token: string | null = null;
    try {
      console.log(`[Notifications]: Requesting Expo token${projectId ? ` for project ${projectId}` : ''}.`);
      const pushTokenData = projectId
        ? await Notifications.getExpoPushTokenAsync({ projectId })
        : await Notifications.getExpoPushTokenAsync();
      token = pushTokenData.data;
    } catch (tokenErr) {
      console.error('[Notifications]: Could not fetch an Expo push token. Check the active EAS project ID and notification credentials.', tokenErr);
    }

    if (!token || !/^(Expo|Exponent)PushToken\[.+\]$/.test(token)) {
      console.error('[Notifications]: No compatible Expo push token was returned; device was not registered.');
      return null;
    }

    let registration: any = { success: false };
    const installationId = await getPushInstallationId();
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        registration = await apiRequest('/notifications/register-token', {
          method: 'POST',
          body: JSON.stringify({
            token,
            platform: Platform.OS,
            installationId
          })
        });
        if (registration.success) break;
      } catch (reqErr) {
        console.warn(`[Notifications]: Registration attempt ${attempt} failed:`, reqErr);
      }
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 2000));
    }

    if (!registration.success) {
      console.error('[Notifications]: Backend token registration failed after retries:', registration.error || 'Unknown error');
      return null;
    }

    console.log('[Notifications]: Push token registered successfully with backend.');
    lastPushRegistrationSucceeded = true;
    return token;
  } catch (error) {
    console.error('[Notifications]: Error registering push token:', error instanceof Error ? error.message : error);
    return null;
  }
}

export async function notifyLoginSuccess(userName: string) {
  const title = 'Login successful 🎉';
  const body = `You've logged in successfully, ${userName}. Explore PDFs and community chat.`;

  // 1. In-app visual notification (always visible, even if system push is blocked or disabled)
  try {
    showIceMessage(title, `Welcome back, ${userName}! Explore past papers, notes, and community chat.`);
  } catch (err) {
    console.warn('[Notifications]: Could not show in-app login alert:', err);
  }

  // 2. Web browser push notification (Web / Localhost)
  if (Platform.OS === 'web') {
    try {
      sendWebBrowserNotification(title, body);
    } catch (err) {
      console.warn('[Notifications]: Could not show web browser notification:', err);
    }
    return;
  }

  // 3. Android & iOS native push notification (Heads-up system banner)
  try {
    if (Platform.OS === 'android') {
      await configureAndroidChannels();
    }
    const hasPermission = await ensureNotificationPermission();
    if (!hasPermission) {
      console.log('[Notifications]: Notification permission not granted, in-app notification shown instead.');
      return;
    }

    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.MAX,
        ...(Platform.OS === 'android' ? { channelId: LOGIN_NOTIFICATION_CHANNEL_ID } : {}),
        data: { screen: 'home', channelId: LOGIN_NOTIFICATION_CHANNEL_ID }
      },
      trigger: null
    });
    console.log('[Notifications]: Login success notification scheduled:', notificationId);
  } catch (error) {
    console.warn('[Notifications]: Could not show login success notification:', error);
  }
}

export const formatSmartNotificationSnippet = (
  text?: string,
  fileAttachment?: any,
  stickerId?: string
): string => {
  const cleanText = (text || '').trim();

  if (fileAttachment && (fileAttachment.url || fileAttachment.name || fileAttachment.type || fileAttachment.paperId)) {
    const rawType = (fileAttachment.type || '').toLowerCase();
    const name = (fileAttachment.name || fileAttachment.title || '').toLowerCase();
    const url = (fileAttachment.url || '').toLowerCase();

    const isVideo =
      rawType === 'video' ||
      /\.(mp4|mov|m4v|webm|mkv|avi|3gp|flv|wmv)($|\?)/i.test(name) ||
      /\.(mp4|mov|m4v|webm|mkv|avi|3gp|flv|wmv)($|\?)/i.test(url) ||
      /\/video\/upload\//i.test(url);

    const isImage =
      !isVideo &&
      (rawType === 'image' ||
        /\.(jpg|jpeg|png|gif|webp|bmp|heic|svg)($|\?)/i.test(name) ||
        /\.(jpg|jpeg|png|gif|webp|bmp|heic|svg)($|\?)/i.test(url) ||
        /\/image\/upload\//i.test(url));

    const isAudio =
      !isVideo &&
      !isImage &&
      (rawType === 'audio' ||
        /\.(mp3|wav|m4a|aac|ogg|opus|amr)($|\?)/i.test(name) ||
        /\.(mp3|wav|m4a|aac|ogg|opus|amr)($|\?)/i.test(url));

    if (isVideo) {
      return cleanText ? `\u{1F3A5} ${cleanText}` : '\u{1F3A5} Video';
    }

    if (isImage) {
      return cleanText ? `\u{1F4F7} ${cleanText}` : '\u{1F4F7} Photo';
    }

    if (isAudio) {
      return cleanText ? `\u{1F3A4} ${cleanText}` : '\u{1F3A4} Voice message';
    }

    // Document / PDF / Notes
    const cleanDocName = (fileAttachment.title || fileAttachment.name || 'Document')
      .replace(/[_-]/g, ' ')
      .trim();
    return cleanText ? `\u{1F4C4} ${cleanText}` : `\u{1F4C4} ${cleanDocName}`;
  }

  if (stickerId) {
    return cleanText ? `\u{2728} ${cleanText}` : '\u{2728} Sticker';
  }

  return cleanText || 'New message';
};

export async function scheduleLocalMissedMessagesNotification(
  senderName: string,
  messageText: string,
  screen: 'community' | 'chat' = 'community',
  conversationId?: string,
  fileAttachment?: any,
  stickerId?: string
) {
  const formattedBody = formatSmartNotificationSnippet(messageText, fileAttachment, stickerId);
  if (Platform.OS === 'web') {
    sendWebBrowserNotification(`💬 ${senderName}`, formattedBody);
    return;
  }

  try {
    await configureAndroidChannels();
    if (!await ensureNotificationPermission()) return;

    await Notifications.scheduleNotificationAsync({
      content: {
        title: senderName,
        body: formattedBody,
        sound: 'default',
        categoryIdentifier: COMMUNITY_MESSAGE_CATEGORY,
        data: {
          notificationType: 'community_message',
          screen,
          channelId: screen === 'community' ? COMMUNITY_NOTIFICATION_CHANNEL_ID : GENERAL_NOTIFICATION_CHANNEL_ID,
          conversationId
        }
      },
      trigger: {
        seconds: 1,
        channelId: screen === 'community' ? COMMUNITY_NOTIFICATION_CHANNEL_ID : GENERAL_NOTIFICATION_CHANNEL_ID
      }
    });
  } catch (error) {
    console.warn('[Notifications]: Could not schedule local notification:', error);
  }
}
export function setupNotificationResponseListener(onNavigate: (screenPath: string) => void) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
    return () => {};
  }

  // Handle app cold-start launch when student taps a push notification while app was completely closed
  Notifications.getLastNotificationResponseAsync()
    .then(async (response) => {
      if (response?.notification) {
        await cacheCommunityNotificationSnapshot(response.notification);
        const data = response.notification.request.content.data;
        if (data?.notificationType === 'forum_live' && typeof data.liveSessionId === 'string') {
          onNavigate(`/community?joinLiveId=${encodeURIComponent(data.liveSessionId)}`);
        } else if (data && (data.screen === 'community' || data.channelId === 'community_chat')) {
          void handleCommunityNotificationAction(response);
          onNavigate('/(tabs)/messages');
        } else if (data && data.screen === 'chat' && data.conversationId) {
          onNavigate(`/chat/${data.conversationId}`);
        }
      }
    })
    .catch((error) => console.warn('[Notifications]: Could not handle the launch notification:', error));

  if (!communitySnapshotReceivedSubscription) {
    communitySnapshotReceivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      void cacheCommunityNotificationSnapshot(notification);
    });
  }
  // Handle taps while app is running or in background
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    void (async () => {
      const data = response.notification.request.content.data;
      if (response.actionIdentifier === 'cancel_download_action') {
        const downloadKey = data?.downloadKey;
        if (typeof downloadKey === 'string' && downloadKey.length > 0) {
          downloadCancelHandlers.forEach((h) => {
            try { h(downloadKey); } catch (_) {}
          });
        }
        return;
      }
      await cacheCommunityNotificationSnapshot(response.notification);
      if (data?.notificationType === 'forum_live' && typeof data.liveSessionId === 'string') {
        onNavigate(`/community?joinLiveId=${encodeURIComponent(data.liveSessionId)}`);
      } else if (data && (data.screen === 'community' || data.channelId === 'community_chat')) {
        void handleCommunityNotificationAction(response);
        onNavigate('/(tabs)/messages');
      } else if (data && data.screen === 'chat' && data.conversationId) {
        onNavigate(`/chat/${data.conversationId}`);
      }
    })().catch((error) => console.warn('[Notifications]: Could not handle notification response:', error));
  });

  return () => {
    subscription.remove();
  };
}

export function setupForumLiveNotificationCleanup(): () => void {
  if (Platform.OS === 'web') return () => {};

  let socket: Awaited<ReturnType<typeof getSocket>> | null = null;
  let disposed = false;
  const dismissMatching = async (shouldDismiss: (sessionId: string) => boolean) => {
    try {
      const presented = await Notifications.getPresentedNotificationsAsync();
      const stale = presented.filter((notification) => {
        const data = notification.request.content.data as any;
        return data?.notificationType === 'forum_live' && shouldDismiss(String(data.liveSessionId || ''));
      });
      await Promise.all(stale.map((notification) => Notifications.dismissNotificationAsync(notification.request.identifier).catch(() => {})));
    } catch (error) {
      console.warn('[Notifications]: Could not clear stale forum live alerts:', error);
    }
  };
  const requestStatus = () => {
    if (socket?.connected) socket.emit('community:request_live_notification_status');
  };
  const handleEnd = (data?: { liveSessionId?: string }) => {
    const endedId = String(data?.liveSessionId || '');
    void dismissMatching((id) => !endedId || id === endedId);
  };
  const handleStatus = (status?: { active?: boolean; liveSessionId?: string }) => {
    const activeId = status?.active ? String(status.liveSessionId || '') : '';
    void dismissMatching((id) => !activeId || id !== activeId);
  };
  const received = Notifications.addNotificationReceivedListener((notification) => {
    if ((notification.request.content.data as any)?.notificationType === 'forum_live') requestStatus();
  });
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') requestStatus();
  });
  void getSocket().then((connectedSocket) => {
    socket = connectedSocket;
    if (disposed) return;
    socket.on('community:live_notification_end', handleEnd);
    socket.on('community:live_notification_status', handleStatus);
    (socket as any).io?.on('open', requestStatus);
    requestStatus();
  }).catch((error) => console.warn('[Notifications]: Could not monitor forum live status:', error));

  return () => {
    disposed = true;
    received.remove();
    appState.remove();
    socket?.off('community:live_notification_end', handleEnd);
    socket?.off('community:live_notification_status', handleStatus);
    (socket as any)?.io?.off('open', requestStatus);
  };
}

export async function dismissForumLiveNotificationForSession(liveSessionId: string): Promise<void> {
  if (Platform.OS === 'web' || !liveSessionId) return;
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    const matching = presented.filter((notification) => {
      const data = notification.request.content.data as any;
      return data?.notificationType === 'forum_live' && String(data.liveSessionId || '') === liveSessionId;
    });
    await Promise.all(matching.map((notification) => Notifications.dismissNotificationAsync(notification.request.identifier).catch(() => {})));
  } catch (error) {
    console.warn('[Notifications]: Could not clear joined forum live alert:', error);
  }
}

async function handleCommunityNotificationAction(response: Notifications.NotificationResponse) {
  const action = response.actionIdentifier;
  if (action === Notifications.DEFAULT_ACTION_IDENTIFIER || action === 'open_forum') return;

  const data = response.notification.request.content.data as any;
  const messageId = data?.messageId ? String(data.messageId) : '';
  try {
    if (action === 'mark_read' && messageId) {
      await apiRequest(`/community/messages/${encodeURIComponent(messageId)}/read`, { method: 'POST' });
      return;
    }

    if (action === 'reply' && response.userText?.trim()) {
      await apiRequest('/community/messages', {
        method: 'POST',
        body: JSON.stringify({
          text: response.userText.trim(),
          replyTo: messageId ? {
            id: messageId,
            senderName: data?.senderName || 'Student',
            text: data?.messagePreview || ''
          } : undefined
        })
      });
    }
  } catch (error) {
    console.warn('[Notifications]: Message action failed:', error);
  }
}

export function sendWebBrowserNotification(title: string, body: string, onClick?: () => void) {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !('Notification' in window)) {
    return;
  }

  const trigger = () => {
    try {
      const notif = new Notification(title, {
        body,
        icon: '/favicon.png'
      });
      if (onClick) {
        notif.onclick = () => {
          window.focus();
          onClick();
        };
      }
    } catch (e) {}
  };

  if (Notification.permission === 'granted') {
    trigger();
  } else if (Notification.permission !== 'denied') {
    Notification.requestPermission().then((permission) => {
      if (permission === 'granted') {
        trigger();
      }
    });
  }
}

type DownloadCancelHandler = (downloadKey: string) => void;
const downloadCancelHandlers = new Set<DownloadCancelHandler>();

export function registerDownloadCancelHandler(handler: DownloadCancelHandler): () => void {
  downloadCancelHandlers.add(handler);
  return () => {
    downloadCancelHandlers.delete(handler);
  };
}

let lastDownloadNotifyTime = 0;

export async function showDownloadProgressNotification(
  downloadKey: string,
  filename: string,
  progress: number,
  bytesText: string
) {
  const now = Date.now();
  if (progress < 100 && now - lastDownloadNotifyTime < 1200) {
    return;
  }
  lastDownloadNotifyTime = now;

  if (Platform.OS === 'web') return;

  try {
    const hasPermission = await ensureNotificationPermission();
    if (!hasPermission) return;

    if (Platform.OS === 'android') {
      await configureAndroidChannels();
    }

    const identifier = `dl_${downloadKey}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);

    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title: `Downloading ${filename}`,
        body: `${progress}% • ${bytesText}`,
        sound: false,
        priority: Notifications.AndroidNotificationPriority.LOW,
        categoryIdentifier: DOWNLOAD_NOTIFICATION_CATEGORY,
        ...(Platform.OS === 'android' ? { channelId: DOWNLOADS_NOTIFICATION_CHANNEL_ID } : {}),
        data: { downloadKey, filename, type: 'media_download' }
      },
      trigger: null
    });
  } catch (_) {}
}

export async function showDownloadCompleteNotification(
  downloadKey: string,
  filename: string
) {
  const identifier = `dl_${downloadKey}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);

  if (Platform.OS === 'web') {
    sendWebBrowserNotification('Download Complete ✅', `"${filename}" saved for offline viewing.`);
    return;
  }

  try {
    const hasPermission = await ensureNotificationPermission();
    if (!hasPermission) return;

    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title: 'Download Complete ✅',
        body: `"${filename}" saved for offline viewing.`,
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.DEFAULT,
        ...(Platform.OS === 'android' ? { channelId: GENERAL_NOTIFICATION_CHANNEL_ID } : {}),
        data: { downloadKey, filename, type: 'download_complete', screen: 'academics' }
      },
      trigger: null
    });
  } catch (_) {}
}

export async function dismissDownloadNotification(downloadKey: string) {
  const identifier = `dl_${downloadKey}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  if (Platform.OS === 'web') return;
  try {
    await Notifications.dismissNotificationAsync(identifier);
  } catch (_) {}
}

