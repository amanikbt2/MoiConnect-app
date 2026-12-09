import { showIceMessage } from '../../src/components/IceMessageCard';
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Modal,
  Alert,
  PanResponder,
  Animated,
  ScrollView,
  Linking,
  Image,
  StatusBar
} from 'react-native';
import { WebView } from 'react-native-webview';
import { router } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useAppNavigation } from '../../src/utils/navigation';
import { useAuth } from '../../src/context/AuthContext';
import { useTheme } from '../../src/context/ThemeContext';
import { apiRequest } from '../../src/services/api';
import { getSocket } from '../../src/services/socket';
import {
  cacheMessages,
  getCachedMessages,
  enqueueOfflineMessage,
  saveDownloadedPaper,
  getDownloadedPapers
} from '../../src/services/offlineStorage';
import {
  SendIcon,
  PaperclipIcon,
  SmileIcon,
  FileTextIcon,
  DownloadIcon,
  CheckIcon,
  ReplyIcon,
  CameraIcon,
  CloseIcon,
  ImageIcon,
  VideoIcon
} from '../../src/components/Icons';
import { LinkifiedText } from '../../src/components/LinkifiedText';
import { PDFViewerModal, PDFDocumentItem } from '../../src/components/PDFViewerModal';
import { getSmartReplySnippet, getReplyAttachmentThumbnail } from '../../src/utils/chatReplyUtils';
import {
  formatPreciseMessageTimestamp,
  mergeMessagesByIdentity,
  sortMessagesChronologically
} from '../../src/utils/messageOrdering';

export interface FileAttachment {
  name: string;
  url: string;
  size: string;
  type: 'pdf' | 'doc' | 'image' | 'video';
  paperId?: string;
  title?: string;
  unitCode?: string;
  unitName?: string;
  school?: string;
  pages?: string;
  author?: string;
}

const EMOJI_OPTIONS = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥'];

const SAMPLE_ATTACHMENTS: FileAttachment[] = [];

const isVideoAttachment = (file?: { type?: string; url?: string; name?: string } | null): boolean => {
  if (!file) return false;
  if (file.type === 'video') return true;
  const name = (file.name || '').toLowerCase();
  const url = (file.url || '').toLowerCase();
  return Boolean(name.match(/\.(mp4|mov|m4v|webm|mkv|avi|3gp|flv|wmv)$/i)) ||
    Boolean(url.match(/\.(mp4|mov|m4v|webm|mkv|avi|3gp|flv|wmv)(\?.*)?$/i)) ||
    url.includes('/video/upload/');
};

const isImageAttachment = (file?: { type?: string; url?: string; name?: string } | null): boolean => {
  if (!file) return false;
  if (file.type === 'image') return true;
  const name = (file.name || '').toLowerCase();
  const url = (file.url || '').toLowerCase();
  return Boolean(name.match(/\.(jpg|jpeg|png|gif|webp|bmp|heic|svg)$/i)) ||
    Boolean(url.match(/\.(jpg|jpeg|png|gif|webp|bmp|heic|svg)(\?.*)?$/i)) ||
    url.includes('/image/upload/');
};

const isMediaAttachment = (file?: { type?: string; url?: string; name?: string } | null): boolean => {
  return isImageAttachment(file) || isVideoAttachment(file);
};

const getCloudinaryVideoPreviewUrl = (url: string): string => {
  if (!url || typeof url !== 'string') return '';
  if (!url.includes('/video/upload/')) return url;
  const [path, query] = url.split('?');
  const previewPath = path.replace('/video/upload/', '/video/upload/so_0/').replace(/\.[^./]+$/, '.jpg');
  return query ? `${previewPath}?${query}` : previewPath;
};

const getVideoPlayerHtml = (url: string): string => {
  const safeUrl = (url || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" /><style>html,body{margin:0;padding:0;width:100%;height:100%;background:#020617;overflow:hidden;display:flex;align-items:center;justify-content:center}video{width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;background:#020617;outline:none}</style></head><body><video controls autoplay playsinline webkit-playsinline src="${safeUrl}"></video></body></html>`;
};

function SwipeableMessageItem({
  children,
  onReply
}: {
  children: React.ReactNode;
  onReply: () => void;
}) {
  const panX = useRef(new Animated.Value(0)).current;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gestureState) => {
        return Math.abs(gestureState.dx) > 15 && Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.5;
      },
      onPanResponderMove: (_, gestureState) => {
        if (gestureState.dx > 0) {
          const resistance = 1 + gestureState.dx / 140;
          const translated = Math.min(gestureState.dx / resistance, 70);
          panX.setValue(translated);
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (gestureState.dx > 45) {
          onReply();
        }
        Animated.spring(panX, {
          toValue: 0,
          friction: 7,
          tension: 90,
          useNativeDriver: Platform.OS !== 'web'
        }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(panX, {
          toValue: 0,
          useNativeDriver: Platform.OS !== 'web'
        }).start();
      }
    })
  ).current;

  const iconScale = panX.interpolate({
    inputRange: [0, 30, 60],
    outputRange: [0.4, 0.9, 1.15],
    extrapolate: 'clamp'
  });

  const iconOpacity = panX.interpolate({
    inputRange: [0, 15, 45],
    outputRange: [0, 0.6, 1],
    extrapolate: 'clamp'
  });

  return (
    <View style={{ position: 'relative', width: '100%' }}>
      <Animated.View
        style={{
          position: 'absolute',
          left: 10,
          top: 0,
          bottom: 0,
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1,
          opacity: iconOpacity,
          transform: [{ scale: iconScale }]
        }}
      >
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor: '#dcfce7',
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1.5,
            borderColor: '#bbf7d0',
            shadowColor: '#15803d',
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.15,
            shadowRadius: 4,
            elevation: 3
          }}
        >
          <ReplyIcon color="#15803d" size={16} />
        </View>
      </Animated.View>

      <Animated.View
        {...panResponder.panHandlers}
        style={{
          transform: [{ translateX: panX }],
          width: '100%'
        }}
      >
        {children}
      </Animated.View>
    </View>
  );
}



export default function ChatRoomScreen({ route }: any) {
  const { isDark, colors } = useTheme();
  const conversationId = route?.params?.id;
  const [messages, setMessages] = useState<any[]>([]);
  const displayMessages = React.useMemo(
    () => sortMessagesChronologically(messages).reverse(),
    [messages]
  );
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [selectedFile, setSelectedFile] = useState<FileAttachment | null>(null);
  const [previewDoc, setPreviewDoc] = useState<PDFDocumentItem | null>(null);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [showFileModal, setShowFileModal] = useState(false);
  const [pickingMediaKind, setPickingMediaKind] = useState<'image' | 'video' | 'doc' | 'camera' | null>(null);
  const [mediaPreview, setMediaPreview] = useState<FileAttachment | null>(null);
  const [downloadingAttachmentKey, setDownloadingAttachmentKey] = useState<string | null>(null);
  const [availableFiles, setAvailableFiles] = useState<FileAttachment[]>(SAMPLE_ATTACHMENTS);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<any | null>(null);
  const [firstUnreadMsgId, setFirstUnreadMsgId] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState<number>(0);

  const { user } = useAuth();
  const flatListRef = useRef<FlatList>(null);

  useEffect(() => {
    if (showFileModal) {
      loadFiles();
    }
  }, [showFileModal]);

  const loadFiles = async () => {
    try {
      const downloaded = await getDownloadedPapers();
      const converted: FileAttachment[] = downloaded.map((p) => {
        const savedTitle = (p.title || '').trim();
        const cleanTitle = !savedTitle || /^untitled(?: material)?$/i.test(savedTitle)
          ? p.unitName || p.department || 'Academic Material'
          : savedTitle;
        const cleanCode = p.unitCode || p.courseCode || 'MOI';
        const fileName = `${cleanCode}_${cleanTitle.replace(/[^a-zA-Z0-9_]/g, '_')}.pdf`;
        return {
          name: fileName,
          url: p.fileUrl || '',
          size: '1.8 MB',
          type: 'pdf',
          paperId: p._id,
          title: cleanTitle,
          unitCode: cleanCode,
          unitName: p.unitName || p.department || cleanTitle,
          school: p.school || 'Moi University',
          author: typeof p.uploadedBy === 'object' && p.uploadedBy ? (p.uploadedBy as any).name || 'Moi Student' : 'Moi Student'
        };
      });
      const combined = [...converted, ...SAMPLE_ATTACHMENTS];
      const unique = combined.filter((v, i, a) => a.findIndex(t => t.name === v.name) === i);
      setAvailableFiles(unique);
    } catch (e) {
      setAvailableFiles(SAMPLE_ATTACHMENTS);
    }
  };

  const scrollToMessage = (msgId: string) => {
    try {
      const index = displayMessages.findIndex((m) => (m._id || m.id) === msgId);
      if (index !== -1 && flatListRef.current) {
        flatListRef.current.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
      }
    } catch (err) {
      console.warn('[Chat] scrollToMessage failed:', err);
    }
  };

  useEffect(() => {
    if (conversationId && user) {
      loadMessageHistory();
      setupSocketListeners();
    }
  }, [conversationId, user]);

  const loadMessageHistory = async () => {
    const cached = await getCachedMessages(conversationId);
    if (cached && cached.length > 0) {
      setMessages((current) => mergeMessagesByIdentity(current, cached));
      setLoading(false);
    } else {
      setLoading(true);
    }

    const res: any = await apiRequest<any>(`/conversations/${conversationId}/messages`);
    setLoading(false);
    if (res?.success && Array.isArray(res.data)) {
      setMessages((current) => {
        const updated = mergeMessagesByIdentity(current, res.data);
        void cacheMessages(conversationId, updated);
        return updated;
      });
    }
  };

  const setupSocketListeners = async () => {
    try {
      const socket = await getSocket();
      socket.emit('join_conversation', conversationId);

      socket.on('receive_message', (newMessage: any) => {
        if (newMessage.conversationId === conversationId) {
          setMessages((prev) => {
            const updated = mergeMessagesByIdentity(prev, [newMessage]);
            cacheMessages(conversationId, updated);
            return updated;
          });
        }
      });

      return () => {
        socket.off('receive_message');
      };
    } catch (e) {
      console.warn('Socket setup error', e);
    }
  };

  const handleSend = async () => {
    if ((!text.trim() && !selectedFile) || !user || !conversationId) return;

    const messageText = text.trim();
    const fileToAttach = selectedFile;
    const replyToData = replyingTo
      ? {
          id: replyingTo._id || replyingTo.id,
          senderName:
            typeof replyingTo.senderId === 'object' && replyingTo.senderId?.name
              ? replyingTo.senderId.name
              : replyingTo.senderName || 'User',
          text: replyingTo.text,
          fileAttachment: replyingTo.fileAttachment
        }
      : undefined;

    setText('');
    setSelectedFile(null);
    setReplyingTo(null);
    setSending(true);

    try {
      const res = await apiRequest(`/conversations/messages`, {
        method: 'POST',
        body: JSON.stringify({
          conversationId,
          text: messageText,
          fileAttachment: fileToAttach,
          replyTo: replyToData
        })
      });

      if (res.success && res.data?.message) {
        setMessages((prev) => {
          const updated = mergeMessagesByIdentity(prev, [res.data.message]);
          cacheMessages(conversationId, updated);
          return updated;
        });
      } else {
        const tempMsg: any = {
          _id: `temp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          conversationId,
          senderId: user._id,
          text: messageText,
          fileAttachment: fileToAttach,
          replyTo: replyToData,
          reactions: {},
          createdAt: new Date().toISOString()
        };
        await enqueueOfflineMessage({
          tempId: tempMsg._id,
          conversationId,
          text: messageText,
          senderId: user._id,
          createdAt: tempMsg.createdAt
        });
        setMessages((prev) => {
          const updated = mergeMessagesByIdentity(prev, [tempMsg]);
          void cacheMessages(conversationId, updated);
          return updated;
        });
      }
    } catch (err) {
      console.warn('Send error:', err);
    } finally {
      setSending(false);
    }
  };

  const handleToggleReaction = (msgId: string, emoji: string) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg._id !== msgId) return msg;

        const currentReactions = { ...(msg.reactions || {}) };
        const myPrev = msg.myReaction;

        if (myPrev === emoji) {
          currentReactions[emoji] = (currentReactions[emoji] || 1) - 1;
          if (currentReactions[emoji] <= 0) delete currentReactions[emoji];
          return { ...msg, reactions: currentReactions, myReaction: undefined };
        } else {
          if (myPrev && currentReactions[myPrev]) {
            currentReactions[myPrev] -= 1;
            if (currentReactions[myPrev] <= 0) delete currentReactions[myPrev];
          }
          currentReactions[emoji] = (currentReactions[emoji] || 0) + 1;
          return { ...msg, reactions: currentReactions, myReaction: emoji };
        }
      })
    );
    setActiveReactionMsgId(null);
  };

  const handleOpenFileAttachment = (file: FileAttachment) => {
    if (file.type === 'pdf') {
      const cleanTitle = file.title || file.name.replace(/\.pdf$/i, '').replace(/_/g, ' ');
      const docItem: PDFDocumentItem = {
        id: file.paperId || `att_${Date.now()}`,
        title: cleanTitle,
        unitCode: file.unitCode || 'MOI',
        unitName: file.unitName || file.school || 'Academic Material',
        school: file.school || 'Moi University',
        fileUrl: file.url,
        author: file.author || 'Moi Student',
        summary: `Shared material: ${cleanTitle}`,
        sampleText: `Shared document content for ${file.unitCode || 'course'}: ${cleanTitle}.`
      };
      setPreviewDoc(docItem);
      setShowPreviewModal(true);
    } else if (file.type === 'video' || file.type === 'image' || isVideoAttachment(file) || Boolean(file.url?.match(/\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i))) {
      setMediaPreview({
        ...file,
        type: isVideoAttachment(file) ? 'video' : (file.type === 'image' || file.url?.match(/\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i) ? 'image' : file.type)
      });
    } else {
      Linking.openURL(file.url).catch(() => {});
    }
  };

  const handleDownloadFileAttachment = async (file: FileAttachment) => {
    try {
      const downloadKey = file.paperId || file.url;
      setDownloadingAttachmentKey(downloadKey);
      const paperId = file.paperId || `att_${Date.now()}`;
      const title = file.title || file.name.replace(/\.pdf$/i, '').replace(/_/g, ' ');
      await saveDownloadedPaper({
        _id: paperId,
        school: file.school || 'Moi University',
        department: file.unitName || file.unitCode || 'Academic Material',
        courseCode: file.unitCode || 'MOI',
        unitCode: file.unitCode || 'MOI',
        unitName: file.unitName || title,
        type: 'notes',
        title: title,
        examYear: 2025,
        fileUrl: file.url,
        fileType: file.type === 'pdf' ? 'pdf' : (file.type === 'image' ? 'image' : 'video'),
        uploadedBy: { _id: 'moi_student', name: file.author || 'Moi Student' } as any,
        status: 'approved',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });

      showIceMessage(
        'Downloaded Offline',
        `"${title}" saved to your offline downloads tab!`,
        [
          { text: 'OK' },
          { text: 'View Downloads', onPress: () => router.push('/(tabs)/downloads') }
        ]
      );
    } catch (e) {
      showIceMessage('Download Error', 'Could not save attachment offline.');
    } finally {
      setDownloadingAttachmentKey(null);
    }
  };

  const handlePickMedia = async (kind: 'image' | 'video') => {
    try {
      setPickingMediaKind(kind);
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setPickingMediaKind(null);
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: kind === 'image' ? ImagePicker.MediaTypeOptions.Images : ImagePicker.MediaTypeOptions.Videos,
        allowsEditing: false,
        quality: 0.9
      });
      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        const size = asset.fileSize ? (asset.fileSize / (1024 * 1024)).toFixed(1) + ' MB' : 'Media file';
        setSelectedFile({ name: asset.fileName || (kind === 'image' ? 'image.jpg' : 'video.mp4'), url: asset.uri, size, type: kind });
        setShowFileModal(false);
      }
    } catch (err) {
      console.log('Media picker error:', err);
    } finally {
      setPickingMediaKind(null);
    }
  };
  const handleTakeMedia = async () => {
    try {
      setPickingMediaKind('camera');
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setPickingMediaKind(null);
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.All,
        videoMaxDuration: 120,
        quality: 0.9
      });
      if (!result.canceled && result.assets?.[0]) {
        const asset = result.assets[0];
        const type: 'image' | 'video' = asset.type === 'video' ? 'video' : 'image';
        const size = asset.fileSize ? (asset.fileSize / (1024 * 1024)).toFixed(1) + ' MB' : 'Media file';
        setSelectedFile({ name: asset.fileName || (type === 'video' ? 'camera_video.mp4' : 'camera_photo.jpg'), url: asset.uri, size, type });
        setShowFileModal(false);
      }
    } catch (err) {
      console.log('Camera error:', err);
    } finally {
      setPickingMediaKind(null);
    }
  };
  const handlePickFromPhone = async () => {
    try {
      setPickingMediaKind('doc');
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const mime = asset.mimeType || '';
        let fileType: 'pdf' | 'doc' | 'image' | 'video' = 'pdf';
        if (mime.includes('image')) {
          fileType = 'image';
        } else if (mime.includes('video') || asset.name.match(/\.(mp4|mov|m4v|webm|mkv|avi)$/i)) {
          fileType = 'video';
        } else if (mime.includes('word') || asset.name.endsWith('.doc') || asset.name.endsWith('.docx')) {
          fileType = 'doc';
        }

        const formattedSize = asset.size
          ? asset.size > 1024 * 1024
            ? `${(asset.size / (1024 * 1024)).toFixed(1)} MB`
            : `${Math.round(asset.size / 1024)} KB`
          : '1.2 MB';

        setSelectedFile({
          name: asset.name,
          url: asset.uri,
          size: formattedSize,
          type: fileType
        });
        setShowFileModal(false);
      }
    } catch (err) {
      console.log('Document picker error:', err);
    } finally {
      setPickingMediaKind(null);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, isDark && { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#15803d" />
          <Text style={[styles.loadingText, isDark && { color: colors.mutedText }]}>Loading Messages...</Text>
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          data={displayMessages}
          inverted={true}
          keyExtractor={(item, index) => item._id || index.toString()}
          contentContainerStyle={styles.messageList}
          renderItem={({ item }) => {
            const sender = typeof item.senderId === 'object' ? (item.senderId as any) : null;
            const isMe = (sender ? sender._id : item.senderId) === user?._id;
            const isFirstUnread = (item._id || item.id) === firstUnreadMsgId;
            const isPickerOpen = activeReactionMsgId === item._id;
            const hasReactions = item.reactions && Object.keys(item.reactions).length > 0;

            return (
              <View style={{ width: '100%' }}>
                {/* WhatsApp-Style Unread Divider Line */}
                {isFirstUnread && (
                  <View style={styles.unreadDividerContainer}>
                    <View style={styles.unreadDividerLine} />
                    <View style={styles.unreadDividerPill}>
                      <Text style={styles.unreadDividerText}>
                        {unreadCount > 0 ? `${unreadCount} UNREAD ${unreadCount === 1 ? 'MESSAGE' : 'MESSAGES'}` : 'UNREAD MESSAGES'}
                      </Text>
                    </View>
                    <View style={styles.unreadDividerLine} />
                  </View>
                )}

                <SwipeableMessageItem onReply={() => setReplyingTo(item)}>
                  <View style={[styles.bubbleWrapper, isMe ? { alignSelf: 'flex-end' } : { alignSelf: 'flex-start' }]}>
                  {/* Floating Emoji Picker Bar */}
                  {isPickerOpen && (
                    <View style={[styles.reactionPickerBar, isMe ? { right: 0 } : { left: 0 }]}>
                      {EMOJI_OPTIONS.map((emoji) => (
                        <TouchableOpacity
                          key={emoji}
                          style={[
                            styles.emojiPickBtn,
                            item.myReaction === emoji && styles.emojiPickBtnActive
                          ]}
                          onPress={() => handleToggleReaction(item._id, emoji)}
                        >
                          <Text style={{ fontSize: 18 }}>{emoji}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  <TouchableOpacity
                    activeOpacity={0.9}
                    onLongPress={() => setActiveReactionMsgId(isPickerOpen ? null : item._id)}
                    onPress={() => {
                      if (isPickerOpen) setActiveReactionMsgId(null);
                    }}
                    style={[styles.messageBubble, isMe ? styles.myBubble : styles.otherBubble, isDark && !isMe && { backgroundColor: colors.surface, borderColor: colors.border }]}
                  >
                    {!isMe && sender && <Text style={styles.senderName}>{sender.name}</Text>}

                    {/* Engulfed Quoted Reply Box */}
                    {item.replyTo && (
                      <TouchableOpacity
                        activeOpacity={0.85}
                        style={[styles.engulfedQuoteBox, isMe ? styles.engulfedQuoteBoxMe : styles.engulfedQuoteBoxOther]}
                        onPress={() => scrollToMessage(item.replyTo.id || item.replyTo._id)}
                      >
                        <View style={[styles.engulfedAccentBar, isMe ? styles.engulfedAccentBarMe : styles.engulfedAccentBarOther]} />
                        <View style={styles.engulfedContent}>
                          <Text style={[styles.engulfedSender, isMe ? styles.engulfedSenderMe : styles.engulfedSenderOther]} numberOfLines={1}>
                            {item.replyTo.senderName || 'User'}
                          </Text>
                          <Text style={[styles.engulfedText, isMe ? styles.engulfedTextMe : styles.engulfedTextOther]} numberOfLines={2}>
                            {getSmartReplySnippet(item.replyTo)}
                          </Text>
                        </View>
                        {getReplyAttachmentThumbnail(item.replyTo)}
                      </TouchableOpacity>
                    )}

                    {/* File Attachment */}
                    {item.fileAttachment && (
                      <View>
                        {isMediaAttachment(item.fileAttachment) ? (
                          <TouchableOpacity
                            style={styles.chatMediaPreview}
                            onPress={() => setMediaPreview(item.fileAttachment)}
                            activeOpacity={0.85}
                          >
                            <Image
                              source={{
                                uri: (item.fileAttachment.type === 'video' || isVideoAttachment(item.fileAttachment))
                                  ? getCloudinaryVideoPreviewUrl(item.fileAttachment.url)
                                  : item.fileAttachment.url
                              }}
                              style={styles.chatMediaImage}
                              resizeMode="cover"
                            />
                            {(item.fileAttachment.type === 'video' || isVideoAttachment(item.fileAttachment)) && (
                              <View style={styles.chatVideoOverlay}>
                                <View style={styles.chatVideoPlay}><Text style={styles.chatVideoPlayText}>▶</Text></View>
                                <Text style={styles.chatVideoHint}>Tap to play video</Text>
                              </View>
                            )}
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity
                            style={styles.fileCard}
                            onPress={() => handleOpenFileAttachment(item.fileAttachment!)}
                            activeOpacity={0.8}
                          >
                            <View style={styles.fileIconBox}>
                              <FileTextIcon color="#15803d" size={22} />
                            </View>
                            <View style={styles.fileInfo}>
                              <Text style={styles.fileName} numberOfLines={1}>
                                {item.fileAttachment.name}
                              </Text>
                              <Text style={styles.fileMeta}>
                                {item.fileAttachment.size} • {item.fileAttachment.type.toUpperCase()}
                              </Text>
                            </View>
                            {!isMe && (
                              <TouchableOpacity
                                style={styles.fileDownloadBtn}
                                onPress={(e) => {
                                  e.stopPropagation();
                                  handleDownloadFileAttachment(item.fileAttachment);
                                }}
                              >
                                <DownloadIcon color="#ffffff" size={12} />
                              </TouchableOpacity>
                            )}
                          </TouchableOpacity>
                        )}
                      </View>
                    )}

                    {/* Text content with clean text wrapping */}
                    {!!item.text && (
                      <LinkifiedText
                        style={[styles.messageText, isMe ? styles.myMessageText : styles.otherMessageText, isDark && !isMe && { color: colors.text }]}
                        onPressVideo={(videoUrl) => setMediaPreview({ name: 'Video', url: videoUrl, size: '', type: 'video' })}
                      >
                        {item.text}
                      </LinkifiedText>
                    )}

                    <View style={styles.metaRow}>
                      <TouchableOpacity
                        style={{ padding: 2 }}
                        onPress={() => setActiveReactionMsgId(isPickerOpen ? null : item._id)}
                      >
                        <SmileIcon color={isMe ? '#dcfce7' : '#94a3b8'} size={12} />
                      </TouchableOpacity>

                      <Text style={[styles.timeText, isMe ? styles.myTimeText : styles.otherTimeText]}>
                        {formatPreciseMessageTimestamp(item.createdAt) || 'Time unavailable'}
                      </Text>

                      {isMe && <CheckIcon color="#38bdf8" size={12} />}
                    </View>
                  </TouchableOpacity>

                  {/* Reaction Badges */}
                  {hasReactions && (
                    <View style={[styles.reactionBadgeContainer, isMe ? { alignSelf: 'flex-end' } : { alignSelf: 'flex-start' }]}>
                      {Object.entries(item.reactions!).map(([emoji, count]) => (
                        <TouchableOpacity
                          key={emoji}
                          style={[
                            styles.reactionBadge,
                            item.myReaction === emoji && styles.reactionBadgeActive
                          ]}
                          onPress={() => handleToggleReaction(item._id, emoji)}
                        >
                          <Text style={styles.reactionBadgeText}>{emoji} {String(count)}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
              </SwipeableMessageItem>
            </View>
            );
          }}
        />
      )}

      {/* Replying Preview Banner */}
      {replyingTo && (
        <View style={styles.replyPreviewBanner}>
          <View style={styles.replyPreviewAccentBar} />
          <View style={{ flex: 1, marginLeft: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <ReplyIcon color="#15803d" size={13} />
              <Text style={styles.replyPreviewTitle}>
                Replying to <Text style={styles.replyPreviewName}>
                  {typeof replyingTo.senderId === 'object' && replyingTo.senderId?.name
                    ? replyingTo.senderId.name
                    : replyingTo.senderName || 'User'}
                </Text>
              </Text>
            </View>
            <Text style={styles.replyPreviewSnippet} numberOfLines={1}>
              {getSmartReplySnippet(replyingTo)}
            </Text>
          </View>
          {getReplyAttachmentThumbnail(replyingTo)}
          <TouchableOpacity
            style={styles.cancelReplyBtn}
            onPress={() => setReplyingTo(null)}
            activeOpacity={0.7}
          >
            <Text style={styles.cancelReplyText}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Attached File Preview Bar */}
      {selectedFile && (
        <View style={styles.filePreviewBanner}>
          <FileTextIcon color="#15803d" size={20} />
          <View style={{ flex: 1, marginLeft: 8 }}>
            <Text style={styles.filePreviewName} numberOfLines={1}>
              {selectedFile.name}
            </Text>
            <Text style={styles.filePreviewMeta}>{selectedFile.size} • File Ready to Send</Text>
          </View>
          <TouchableOpacity onPress={() => setSelectedFile(null)}>
            <Text style={{ color: '#ef4444', fontWeight: 'bold', fontSize: 16 }}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* WhatsApp Style Input Bar */}
      <View style={styles.inputContainer}>
        <View style={styles.inputPill}>
          <TouchableOpacity
            style={styles.pillIconBtn}
            onPress={() => setShowFileModal(true)}
            activeOpacity={0.7}
          >
            <PaperclipIcon color="#8696a0" size={22} />
          </TouchableOpacity>

          <TextInput
            placeholder="@bot to mention campus bot"
            placeholderTextColor="#8696a0"
            value={text}
            onChangeText={setText}
            style={[styles.textInput, isDark && { color: colors.text }]}
            returnKeyType="send"
            onSubmitEditing={handleSend}
            blurOnSubmit={false}
            onKeyPress={(e: any) => {
              if (Platform.OS === 'web' && e.nativeEvent?.key === 'Enter' && !e.nativeEvent?.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
        </View>

        <TouchableOpacity
          style={[styles.sendBtn, ((!text.trim() && !selectedFile) || sending) && styles.sendBtnDisabled]}
          onPress={handleSend}
          disabled={(!text.trim() && !selectedFile) || sending}
          activeOpacity={0.8}
        >
          {sending
            ? <ActivityIndicator color="#ffffff" size="small" />
            : <SendIcon color="#ffffff" size={19} style={{ marginLeft: 2 }} />}
        </TouchableOpacity>
      </View>

      {/* File Modal */}
      <Modal visible={showFileModal} transparent animationType="fade" onRequestClose={() => setShowFileModal(false)}>
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowFileModal(false)}
        >
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Share Campus File & Document</Text>
              <TouchableOpacity
                onPress={() => setShowFileModal(false)}
                style={[styles.closeIconBtn, isDark && { backgroundColor: colors.surfaceElevated, borderWidth: 1, borderColor: colors.border }]}
                activeOpacity={0.7}
              >
                <CloseIcon color={isDark ? colors.text : '#0f172a'} size={16} />
              </TouchableOpacity>
            </View>

            <Text style={{ fontSize: 13, color: '#64748b', marginBottom: 12 }}>
              Select materials from your downloads or phone's storage:
            </Text>

            <View style={styles.mediaOptionsRow}>
              <TouchableOpacity
                style={[styles.mediaOption, !!pickingMediaKind && styles.mediaOptionDisabled]}
                disabled={!!pickingMediaKind}
                onPress={() => handlePickMedia('image')}
              >
                <View style={[styles.mediaOptionIcon, { backgroundColor: '#eff6ff' }]}>
                  {pickingMediaKind === 'image' ? (
                    <ActivityIndicator size="small" color="#2563eb" />
                  ) : (
                    <ImageIcon color="#2563eb" size={21} />
                  )}
                </View>
                <Text style={styles.mediaOptionLabel}>Image</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.mediaOption, !!pickingMediaKind && styles.mediaOptionDisabled]}
                disabled={!!pickingMediaKind}
                onPress={() => handlePickMedia('video')}
              >
                <View style={[styles.mediaOptionIcon, { backgroundColor: '#fff7ed' }]}>
                  {pickingMediaKind === 'video' ? (
                    <ActivityIndicator size="small" color="#f97316" />
                  ) : (
                    <VideoIcon color="#f97316" size={21} />
                  )}
                </View>
                <Text style={styles.mediaOptionLabel}>Video</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.mediaOption, !!pickingMediaKind && styles.mediaOptionDisabled]}
                disabled={!!pickingMediaKind}
                onPress={handlePickFromPhone}
              >
                <View style={[styles.mediaOptionIcon, { backgroundColor: '#f0fdf4' }]}>
                  {pickingMediaKind === 'doc' ? (
                    <ActivityIndicator size="small" color="#15803d" />
                  ) : (
                    <FileTextIcon color="#15803d" size={21} />
                  )}
                </View>
                <Text style={styles.mediaOptionLabel}>Document</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.mediaOption, !!pickingMediaKind && styles.mediaOptionDisabled]}
                disabled={!!pickingMediaKind}
                onPress={handleTakeMedia}
              >
                <View style={[styles.mediaOptionIcon, { backgroundColor: '#fdf2f8' }]}>
                  {pickingMediaKind === 'camera' ? (
                    <ActivityIndicator size="small" color="#db2777" />
                  ) : (
                    <CameraIcon color="#db2777" size={21} />
                  )}
                </View>
                <Text style={styles.mediaOptionLabel}>Camera</Text>
              </TouchableOpacity>
            </View>
            {!!pickingMediaKind && (
              <View style={styles.mediaLoadingBanner}>
                <ActivityIndicator size="small" color="#15803d" />
                <Text style={styles.mediaLoadingText}>
                  Loading {pickingMediaKind === 'image' ? 'Image' : pickingMediaKind === 'video' ? 'Video' : pickingMediaKind === 'camera' ? 'Camera' : 'Document'}… Please wait
                </Text>
              </View>
            )}
            <Text style={styles.downloadedSectionTitle}>Downloaded materials</Text>
            <ScrollView style={{ maxHeight: 300 }} showsVerticalScrollIndicator={false}>
              {availableFiles.map((file, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={styles.sampleFileOption}
                  onPress={() => {
                    setSelectedFile(file);
                    setShowFileModal(false);
                  }}
                >
                  <FileTextIcon color="#15803d" size={22} />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={styles.sampleFileName}>{file.name}</Text>
                    <Text style={styles.sampleFileMeta}>{file.size} • Ready to share</Text>
                  </View>
                  <Text style={{ color: '#15803d', fontWeight: '700', fontSize: 12 }}>+ Attach</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            
          </Pressable>
        </TouchableOpacity>
      </Modal>
      <PDFViewerModal
          visible={showPreviewModal}
          document={previewDoc}
          onClose={() => setShowPreviewModal(false)}
          onDownload={(doc: PDFDocumentItem) => handleDownloadFileAttachment({
            name: doc.title,
            url: doc.fileUrl,
            size: '1.8 MB',
            type: 'pdf',
            paperId: doc.id,
            title: doc.title,
            unitCode: doc.unitCode,
            unitName: doc.unitName,
            school: doc.school,
            author: doc.author
          })}
        />
      {/* Media Fullscreen Preview Modal (Video Player & Image Viewer) */}
      <Modal
        visible={!!mediaPreview}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setMediaPreview(null)}
      >
        <View style={styles.videoPlayerScreen}>
          <StatusBar barStyle="light-content" />
          <View style={styles.videoPlayerHeader}>
            <Text style={styles.videoPlayerTitle}>
              {mediaPreview && (mediaPreview.type === 'video' || isVideoAttachment(mediaPreview)) ? 'Video' : 'Image'}
            </Text>
            <TouchableOpacity
              style={styles.videoPlayerDownload}
              onPress={() => mediaPreview && handleDownloadFileAttachment(mediaPreview)}
              disabled={!mediaPreview || downloadingAttachmentKey === (mediaPreview.paperId || mediaPreview.url)}
              accessibilityRole="button"
              accessibilityLabel="Download media"
            >
              {downloadingAttachmentKey === (mediaPreview?.paperId || mediaPreview?.url) ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <DownloadIcon color="#ffffff" size={17} />
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.videoPlayerClose}
              onPress={() => setMediaPreview(null)}
              accessibilityRole="button"
              accessibilityLabel="Close media preview"
            >
              <CloseIcon color="#ffffff" size={18} />
            </TouchableOpacity>
          </View>
          {mediaPreview && (mediaPreview.type === 'video' || isVideoAttachment(mediaPreview)) ? (
            <WebView
              source={{ html: getVideoPlayerHtml(mediaPreview.url) }}
              style={styles.videoPlayerWebView}
              originWhitelist={['*']}
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              javaScriptEnabled
              domStorageEnabled
              allowsFullscreenVideo
            />
          ) : mediaPreview ? (
            <Image source={{ uri: mediaPreview.url }} style={styles.fullScreenImagePreview} resizeMode="contain" />
          ) : null}
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc'
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  loadingText: {
    marginTop: 8,
    fontSize: 13,
    color: '#64748b'
  },
  messageList: {
    padding: 16
  },
  bubbleWrapper: {
    maxWidth: '85%',
    marginVertical: 4,
    position: 'relative'
  },
  messageBubble: {
    padding: 12,
    borderRadius: 16,
    flexShrink: 1
  },
  myBubble: {
    backgroundColor: '#15803d',
    borderBottomRightRadius: 4
  },
  otherBubble: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderBottomLeftRadius: 4
  },
  senderName: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803d',
    marginBottom: 4
  },
  messageText: {
    fontSize: 14,
    lineHeight: 20,
    flexShrink: 1,
    flexWrap: 'wrap',
    ...(Platform.OS === 'web' ? { wordBreak: 'break-word' } : {})
  } as any,
  myMessageText: {
    color: '#ffffff'
  },
  otherMessageText: {
    color: '#0f172a'
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    marginTop: 6
  },
  timeText: {
    fontSize: 10
  },
  myTimeText: {
    color: '#dcfce7'
  },
  otherTimeText: {
    color: '#94a3b8'
  },
  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(21, 128, 61, 0.08)',
    borderRadius: 10,
    padding: 10,
    marginBottom: 6,
    gap: 8,
    minWidth: 220,
    borderWidth: 1,
    borderColor: 'rgba(21, 128, 61, 0.2)'
  },
  fileIconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center'
  },
  fileInfo: {
    flex: 1,
    minWidth: 0
  },
  fileName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a'
  },
  fileMeta: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2
  },
  fileDownloadBtn: {
    backgroundColor: '#15803d',
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  reactionPickerBar: {
    position: 'absolute',
    top: -40,
    zIndex: 99,
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 4,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 4
  },
  emojiPickBtn: {
    padding: 4,
    borderRadius: 10
  },
  emojiPickBtnActive: {
    backgroundColor: '#fef08a'
  },
  reactionBadgeContainer: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 2
  },
  reactionBadge: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#cbd5e1'
  },
  reactionBadgeActive: {
    backgroundColor: '#fef08a',
    borderColor: '#eab308'
  },
  reactionBadgeText: {
    fontSize: 11,
    fontWeight: '700'
  },
  filePreviewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0'
  },
  filePreviewName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a'
  },
  filePreviewMeta: {
    fontSize: 11,
    color: '#64748b'
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
    backgroundColor: '#efeae2',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: '#e9edef'
  },
  inputPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 24,
    paddingHorizontal: 8,
    height: 44,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#e9edef'
  },
  pillIconBtn: {
    padding: 6,
    justifyContent: 'center',
    alignItems: 'center'
  },
  textInput: {
    flex: 1,
    fontSize: 14.5,
    color: '#111b21',
    height: 40,
    paddingVertical: 0,
    paddingHorizontal: 6,
    ...(Platform.OS === 'web' ? { outlineStyle: 'none', outlineWidth: 0 } : {})
  } as any,
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#15803d',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#15803d',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3
  },
  sendBtnDisabled: {
    backgroundColor: '#15803d',
    opacity: 0.55
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end'
  },
  modalCard: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800'
  },
  closeIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center'
  },
  mediaOptionsRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  mediaOption: { alignItems: 'center', width: '23%' },
  mediaOptionDisabled: { opacity: 0.5 },
  mediaOptionIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  mediaOptionLabel: { fontSize: 12, color: '#334155', fontWeight: '700' },
  mediaLoadingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 12
  },
  mediaLoadingText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803d'
  },
  downloadedSectionTitle: { fontSize: 12, color: '#64748b', fontWeight: '800', marginBottom: 8 },
  sampleFileOption: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  sampleFileName: {
    fontSize: 13,
    fontWeight: '700'
  },
  sampleFileMeta: {
    fontSize: 11,
    color: '#64748b'
  },
  /* Engulfed Quoted Reply Box Styles */
  engulfedQuoteBox: {
    flexDirection: 'row',
    borderRadius: 10,
    padding: 8,
    marginBottom: 6,
    overflow: 'hidden'
  },
  engulfedQuoteBoxMe: {
    backgroundColor: 'rgba(0, 0, 0, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)'
  },
  engulfedQuoteBoxOther: {
    backgroundColor: 'rgba(21, 128, 61, 0.07)',
    borderWidth: 1,
    borderColor: 'rgba(21, 128, 61, 0.15)'
  },
  engulfedAccentBar: {
    width: 4,
    borderRadius: 2,
    marginRight: 8
  },
  engulfedAccentBarMe: {
    backgroundColor: '#86efac'
  },
  engulfedAccentBarOther: {
    backgroundColor: '#15803d'
  },
  engulfedContent: {
    flex: 1
  },
  engulfedSender: {
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 2
  },
  engulfedSenderMe: {
    color: '#dcfce7'
  },
  engulfedSenderOther: {
    color: '#15803d'
  },
  engulfedText: {
    fontSize: 12,
    lineHeight: 16
  },
  engulfedTextMe: {
    color: 'rgba(255, 255, 255, 0.9)'
  },
  engulfedTextOther: {
    color: '#334155'
  },
  /* Replying Preview Banner Styles */
  replyPreviewBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2
  },
  replyPreviewAccentBar: {
    width: 4,
    height: '100%',
    minHeight: 30,
    backgroundColor: '#15803d',
    borderRadius: 2
  },
  replyPreviewTitle: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600'
  },
  replyPreviewName: {
    color: '#15803d',
    fontWeight: '800'
  },
  replyPreviewSnippet: {
    fontSize: 12,
    color: '#334155',
    marginTop: 2
  },
  cancelReplyBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8
  },
  cancelReplyText: {
    color: '#64748b',
    fontSize: 12,
    fontWeight: '800'
  },
  /* WhatsApp-style Unread Divider */
  unreadDividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 10,
    paddingHorizontal: 12
  },
  unreadDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#15803d',
    opacity: 0.4
  },
  unreadDividerPill: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#bbf7d0',
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginHorizontal: 8,
    shadowColor: '#15803d',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 2
  },
  unreadDividerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803d',
    letterSpacing: 0.5
  },
  chatMediaPreview: {
    width: 280,
    maxWidth: '100%',
    height: 230,
    borderRadius: 13,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    position: 'relative',
    alignSelf: 'stretch',
    marginBottom: 6
  },
  chatMediaImage: {
    width: '100%',
    height: '100%'
  },
  chatVideoOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.18)'
  },
  chatVideoPlay: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(21, 128, 61, 0.94)'
  },
  chatVideoPlayText: {
    color: '#ffffff',
    fontSize: 20,
    marginLeft: 3
  },
  chatVideoHint: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
    marginTop: 8,
    ...(Platform.OS === 'web'
      ? ({ textShadow: '0 1px 2px rgba(0,0,0,0.45)' } as any)
      : {
          textShadowColor: 'rgba(0,0,0,0.45)',
          textShadowOffset: { width: 0, height: 1 },
          textShadowRadius: 2
        })
  },
  videoPlayerScreen: {
    flex: 1,
    backgroundColor: '#020617',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0
  },
  videoPlayerHeader: {
    height: 58,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  videoPlayerTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800'
  },
  videoPlayerDownload: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#15803d',
    marginLeft: 'auto',
    marginRight: 8
  },
  videoPlayerClose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)'
  },
  videoPlayerWebView: {
    flex: 1,
    backgroundColor: '#020617'
  },
  fullScreenImagePreview: {
    flex: 1,
    width: '100%',
    backgroundColor: '#020617'
  }
});
