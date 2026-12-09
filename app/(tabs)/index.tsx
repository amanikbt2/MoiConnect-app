import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  RefreshControl,
  FlatList,
  Image,
  Dimensions,
  Platform,
  AppState
} from 'react-native';
import { useAppNavigation } from '../../src/utils/navigation';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useAuth } from '../../src/context/AuthContext';
import { useUniversity } from '../../src/context/UniversityContext';
import { useTheme } from '../../src/context/ThemeContext';
import { apiRequest } from '../../src/services/api';
import { getShowDemoMaterialsSetting } from '../../src/services/appSettingsService';
import { getMaterialSearchHistoryEntries, saveMaterialSearchQuery, clearMaterialSearchHistory } from '../../src/services/offlineStorage';
import { PortalViewerModal, PortalConfig } from '../../src/components/PortalViewerModal';
import { CompleteProfilePromptModal } from '../../src/components/CompleteProfilePromptModal';
import { getGlobalSearchDestination, rankMaterialsForProfile } from '../../src/utils/materialSearch';
import { reportMaterialSearch } from '../../src/services/searchReportService';
import { parseSmartSearchQuery } from '../../src/utils/smartSearchParser';
import { SmartSearchAutocomplete } from '../../src/components/SmartSearchAutocomplete';
import { useSearchFocus } from '../../src/hooks/useSearchFocus';
import Constants from 'expo-constants';
import { APP_VERSION } from '../../src/config/appVersion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { showIceMessage } from '../../src/components/IceMessageCard';

import {
  SearchIcon,
  FileTextIcon,
  BookIcon,
  HouseIcon,
  StarIcon,
  UsersIcon,
  SparklesIcon,
  DownloadIcon,
  ChevronRightIcon,
  UploadIcon,
  NotesIcon,
  GraduationCapIcon,
  LaptopIcon,
  SendIcon
} from '../../src/components/Icons';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CARD_WIDTH = Math.min(SCREEN_WIDTH * 0.85, 340);
const CARD_GAP = 14;

interface SuggestedMaterial {
  id: string;
  title: string;
  code: string;
  school: string;
  paperType: string;
  downloads: string;
  recommendationTag: string;
  thumbnail: string;
  unitCode?: string;
  courseCode?: string;
  unitName?: string;
  department?: string;
  examYear?: string | number;
  academicYear?: string;
  type?: string;
  ratingScore?: string | number;
}

const SUGGESTED_MATERIALS: SuggestedMaterial[] = [];

function getGreetingText(userName?: string, universityShortName?: string): string {
  const hour = new Date().getHours();
  let timePrefix = 'Jambo';

  if (hour >= 5 && hour < 12) {
    timePrefix = 'Good morning';
  } else if (hour >= 12 && hour < 17) {
    timePrefix = 'Good afternoon';
  } else if (hour >= 17 && hour < 22) {
    timePrefix = 'Good evening';
  } else {
    const swahiliGreetings = ['Jambo', 'Habari', 'Hello'];
    timePrefix = swahiliGreetings[hour % swahiliGreetings.length];
  }

  if (userName && userName.trim()) {
    const firstName = userName.trim().split(' ')[0];
    return `${timePrefix}, ${firstName}`;
  }

  return `${timePrefix}, ${universityShortName ? `${universityShortName} Student` : 'Student'}`;
}


export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { selectedUniversity, ready: universityReady } = useUniversity();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const popupAction = route.params?.popupAction;
  const consumePopupAction = useCallback((action: string) => {
    if (route.params?.popupAction === action) navigation.setParams({ popupAction: undefined });
  }, [navigation, route.params?.popupAction]);
  const { colors, isDark } = useTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const smartIntent = React.useMemo(() => {
    return searchQuery.trim().length > 1 ? parseSmartSearchQuery(searchQuery.trim()) : null;
  }, [searchQuery]);
  const [favoritesCount, setFavoritesCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [activeSuggestedIndex, setActiveSuggestedIndex] = useState(0);
  const [searchHistory, setSearchHistory] = useState<any[]>([]);

  // Built-in Portal Viewer Modal State
  const [activePortal, setActivePortal] = useState<PortalConfig | null>(null);
  const [showPortalModal, setShowPortalModal] = useState(false);

  // Complete Profile Prompt Modal State
  const [showProfilePromptModal, setShowProfilePromptModal] = useState(false);
  // Track which userId we've already shown the prompt for in this component lifetime
  const promptedForUserId = useRef<string | null>(null);

  const handleOpenPortal = (config: PortalConfig) => {
    setActivePortal(config);
    setShowPortalModal(true);
  };

  const openStudentPortal = () => {
    const url = selectedUniversity?.studentPortalUrl || selectedUniversity?.officialWebsiteUrl;
    if (!url) {
      showIceMessage('Portal link unavailable', 'Choose your university in Profile settings, then try again.');
      return;
    }
    let domain = selectedUniversity?.shortName || 'university';
    try { domain = new URL(url).hostname; } catch {}
    void handleOpenPortal({ title: `${selectedUniversity?.name || 'University'} Student Portal`, url, domain });
  };

  const openLearningPortal = () => {
    const hasVerifiedPortal = Boolean(selectedUniversity?.elearningPortalUrl);
    const url = selectedUniversity?.elearningPortalUrl || 'https://elearning.mu.ac.ke/';
    let domain = 'elearning.mu.ac.ke';
    try { domain = new URL(url).hostname; } catch {}
    void handleOpenPortal({
      title: hasVerifiedPortal
        ? selectedUniversity?.elearningPortalName || `${selectedUniversity?.name} E-Learning Portal`
        : 'MUSOMI E-Learning Portal',
      url,
      domain
    });
  };

  useEffect(() => {
    if (!universityReady) return;
    if (popupAction === 'studentPortal') {
      consumePopupAction('studentPortal');
      openStudentPortal();
    } else if (popupAction === 'learningPortal') {
      consumePopupAction('learningPortal');
      openLearningPortal();
    }
  }, [popupAction, universityReady, selectedUniversity, consumePopupAction]);

  const {
    isSearchFocused,
    searchContainerRef,
    handleSearchFocus,
    handleSearchBlur,
    closeSearch,
  } = useSearchFocus();

  const handleGlobalSearch = (overrideQuery?: string, materialTypeOverride?: string) => {
    const query = (overrideQuery ?? searchQuery).trim();
    if (!query) return;
    closeSearch();
    void saveMaterialSearchQuery(query, user).then(() => getMaterialSearchHistoryEntries().then(setSearchHistory));
    void reportMaterialSearch(query, 'home');
    router.push(getGlobalSearchDestination(query, materialTypeOverride));
    setSearchQuery('');
  };

  const handleSearchKeyPress = (event: any) => {
    if (Platform.OS === 'web' && event?.nativeEvent?.key === 'Enter') {
      event.preventDefault?.();
      handleGlobalSearch();
    }
  };

  const flatListRef = useRef<FlatList>(null);
  const isInteracting = useRef(false);

  const { user } = useAuth();
  const router = useAppNavigation();
  const profileComplete = Boolean(
    user?.course && user.course !== 'Unset' &&
    user?.school && user.school !== 'Unset' &&
    user?.yearOfStudy && user.yearOfStudy !== 'Unset'
  );

  useEffect(() => {
    if (user?._id && !profileComplete && promptedForUserId.current !== user._id) {
      promptedForUserId.current = user._id;
      const timer = setTimeout(() => {
        setShowProfilePromptModal(true);
      }, 700);
      return () => clearTimeout(timer);
    }
  }, [user?._id, profileComplete]);

  const handleNavigateToCompleteProfile = () => {
    setShowProfilePromptModal(false);
    router.push('/(tabs)/profile?complete=1');
  };

  const [showDemoMaterials, setShowDemoMaterials] = useState(false);
  const [realSuggestedMaterials, setRealSuggestedMaterials] = useState<SuggestedMaterial[]>([]);

  useEffect(() => {
    void getMaterialSearchHistoryEntries().then(setSearchHistory);
  }, []);

  useEffect(() => {
    fetchDashboardData();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') fetchDashboardData();
    });
    return () => subscription.remove();
  }, [user, searchHistory]);

  const displaySuggestedMaterials = realSuggestedMaterials.length > 0
    ? realSuggestedMaterials.slice(0, 10)
    : (showDemoMaterials ? SUGGESTED_MATERIALS : []);

  // Smart continuous auto-scroll timer for Suggested Materials
  useEffect(() => {
    if (!user || displaySuggestedMaterials.length === 0) return;
    const timer = setInterval(() => {
      if (!isInteracting.current && flatListRef.current) {
        const nextIndex = (activeSuggestedIndex + 1) % displaySuggestedMaterials.length;
        setActiveSuggestedIndex(nextIndex);
        flatListRef.current.scrollToIndex({
          index: nextIndex,
          animated: true,
        });
      }
    }, 3800);

    return () => clearInterval(timer);
  }, [displaySuggestedMaterials.length, Boolean(user), activeSuggestedIndex]);

  useEffect(() => {
    setActiveSuggestedIndex(0);
  }, [displaySuggestedMaterials.length]);

  const fetchDashboardData = async () => {
    try {
      getShowDemoMaterialsSetting().then((enabled) => setShowDemoMaterials(enabled));

      const res = await apiRequest<{ data: any[] }>('/papers');
      if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
        const mapped: SuggestedMaterial[] = res.data.map((p, idx) => ({
          id: p._id || String(idx),
          title: p.title || '',
          code: p.unitCode || p.courseCode || 'MOI',
          unitCode: p.unitCode || p.courseCode || '',
          courseCode: p.courseCode || p.unitCode || '',
          unitName: p.unitName || p.title || '',
          department: p.department || '',
          examYear: p.examYear || '',
          academicYear: p.academicYear || '',
          type: p.type || '',
          ratingScore: p.ratingScore || 0,
          school: p.school || selectedUniversity?.name || 'University',
          paperType: p.type === 'cat'
            ? 'CAT Paper'
            : p.type === 'past_paper'
              ? 'Past Paper'
              : p.type === 'solution'
                ? 'Exam Solution'
                : 'Notes PDF',
          downloads: String(p.downloads || 45),
          recommendationTag: p.mtid ? `MTID: ${p.mtid}` : '✨ Real Uploaded',
          thumbnail: p.thumbnail || 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=600&q=80'
        }));
        const rankedMaterials = rankMaterialsForProfile(mapped, user, searchHistory);
        setRealSuggestedMaterials(rankedMaterials.slice(0, 10));
      } else {
        setRealSuggestedMaterials([]);
      }

      if (user) {
        const favsRes = await apiRequest<{ favorites: any[] }>('/favorites');
        if (favsRes && favsRes.success && favsRes.data && Array.isArray(favsRes.data.favorites)) {
          setFavoritesCount(favsRes.data.favorites.length);
        }
      }
    } catch (e) {
      setRealSuggestedMaterials([]);
      console.warn('Dashboard fetch error', e);
    } finally {
      setRefreshing(false);
    }
  };

  const handleRefresh = () => {
    setRefreshing(true);
    fetchDashboardData();
  };

  const handleScrollBegin = () => {
    isInteracting.current = true;
  };

  const handleScrollEnd = () => {
    setTimeout(() => {
      isInteracting.current = false;
    }, 4000);
  };

  const renderSuggestedCard = ({ item }: { item: SuggestedMaterial }) => {
    const handleCardPress = () => {
      const query = item.unitCode || item.code || item.title;
      if (item.type === 'past_paper' || item.paperType === 'Past Paper' || item.paperType === 'Exam Solution') {
        router.push(`/past-papers?search=${encodeURIComponent(query)}`);
      } else if (item.type === 'cat' || item.paperType === 'CAT Paper') {
        router.push(`/cat-papers?search=${encodeURIComponent(query)}`);
      } else {
        router.push(`/(tabs)/academics?search=${encodeURIComponent(query)}`);
      }
    };

    return (
      <TouchableOpacity
        style={[styles.suggestedCard, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
        activeOpacity={0.88}
        onPress={handleCardPress}
      >
        {/* Thumbnail Header */}
        <View style={styles.thumbnailContainer}>
          <Image
            source={{ uri: item.thumbnail }}
            style={styles.thumbnailImage}
            resizeMode="cover"
          />
          <View style={styles.thumbnailOverlay} />

          {/* Badges */}
          <View style={styles.badgeRow}>
            <View style={styles.paperTypeBadge}>
              <Text style={styles.paperTypeText}>{item.paperType}</Text>
            </View>

            <View style={styles.matchBadge}>
              <SparklesIcon color="#15803d" size={12} style={{ marginRight: 4 }} />
              <Text style={styles.matchText}>{item.recommendationTag}</Text>
            </View>
          </View>
        </View>

        {/* Card Body */}
        <View style={styles.cardBody}>
          <Text style={[styles.cardMeta, isDark && { color: colors.mutedText }]}>
            {item.code} • {item.school}
          </Text>
          <Text style={[styles.cardTitle, isDark && { color: colors.text }]} numberOfLines={2}>
            {item.title}
          </Text>

          <View style={styles.cardFooter}>
            <View style={styles.downloadRow}>
              <DownloadIcon color="#15803d" size={14} style={{ marginRight: 4 }} />
              <Text style={styles.downloadText}>{item.downloads} downloads</Text>
            </View>
            <View style={styles.actionArrow}>
              <ChevronRightIcon color="#15803d" size={16} />
            </View>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView
      style={[styles.container, isDark && { backgroundColor: colors.background }]}
      contentContainerStyle={[styles.content, { paddingBottom: Platform.OS === 'android' ? Math.max(120, insets.bottom + 96) : styles.content.paddingBottom }]}
      keyboardShouldPersistTaps="handled"
      onScrollBeginDrag={closeSearch}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} colors={['#15803d']} />}
    >
      {/* Welcome Banner */}
      <View style={styles.banner}>
        <Text style={styles.welcomeText}>
          {getGreetingText(user?.name, selectedUniversity?.shortName)}
        </Text>
        <Text style={styles.bannerSub}>Find past papers, revision notes, and verified rental houses.</Text>

        {/* Global Search Bar & Autocomplete Dropdown Container */}
        <View ref={searchContainerRef} style={{ position: 'relative', zIndex: 100 }}>
          <View style={[styles.searchBox, isDark && { backgroundColor: colors.input, borderWidth: 1, borderColor: colors.border }]}>
            <SearchIcon color="#94a3b8" size={18} style={{ marginRight: 8 }} />
            <TextInput
              placeholder="Describe what you want..."
              placeholderTextColor={colors.mutedText}
              value={searchQuery}
              onChangeText={setSearchQuery}
              onFocus={handleSearchFocus}
              onBlur={handleSearchBlur}
              onSubmitEditing={() => handleGlobalSearch()}
              onKeyPress={handleSearchKeyPress}
              returnKeyType="search"
              blurOnSubmit={false}
              style={[styles.searchInput, isDark && { color: colors.text }]}
            />
            {searchQuery.trim().length > 0 && (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => handleGlobalSearch()}
                style={styles.searchSendBtn}
              >
                <SendIcon color="#ffffff" size={14} />
              </TouchableOpacity>
            )}
          </View>

          {/* Instant As-You-Type Autocomplete Dropdown */}
          <SmartSearchAutocomplete
            query={searchQuery}
            visible={isSearchFocused}
            showMaterialTypeSuggestion
            onSelectMaterialTypeSuggestion={(query) => handleGlobalSearch(query, smartIntent?.materialType)}
            historyEntries={searchHistory.map((h) => (typeof h === 'string' ? h : h.query))}
            onSelectSuggestion={(suggestion) => {
              closeSearch();
              setSearchQuery(suggestion);
              handleGlobalSearch(suggestion, smartIntent?.materialType);
            }}
            onClearHistory={() => {
              void clearMaterialSearchHistory().then(() => setSearchHistory([]));
            }}
            containerStyle={{ marginTop: 8, marginHorizontal: 0 }}
          />
        </View>

        {/* Smart "Did You Mean" Helper Card */}
        {smartIntent && smartIntent.didYouMeanText && (
          <View style={styles.homeSmartSearchBox}>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => setSearchQuery(smartIntent.correctedQuery || smartIntent.autoPivotSuggestion || smartIntent.didYouMeanText!)}
              style={styles.homeDidYouMeanRow}
            >
              <SparklesIcon color="#15803d" size={14} />
              <Text style={[styles.homeDidYouMeanText, isDark && { color: colors.text }]}>
                Did you mean:{' '}
                <Text style={styles.homeDidYouMeanBold}>{smartIntent.didYouMeanText}</Text>?
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => handleGlobalSearch()}
              style={styles.homeInstantSearchJump}
            >
              <Text style={styles.homeInstantSearchJumpText}>
                Tap to search in {smartIntent.materialType ? smartIntent.materialType.replace('_', ' ').toUpperCase() : 'MCONNECT'} ➔
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Quick Access Actions (2x2 Grid) */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, isDark && { color: colors.text }]}>Quick Access</Text>

        <View style={styles.gridContainer}>
          {/* Past Papers row (full-width feature card) */}
          <TouchableOpacity
            style={[styles.featureCard, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
            activeOpacity={0.7}
            onPress={() => router.push('/past-papers')}
          >
            <View style={[styles.iconWrapper, { backgroundColor: '#dcfce7' }]}>
              <FileTextIcon color="#15803d" size={28} />
            </View>
            <View style={styles.featureCardText}>
              <Text style={[styles.quickTitle, isDark && { color: colors.text }]}>Past Papers</Text>
              <Text style={[styles.quickSub, isDark && { color: colors.mutedText }]}>Exam revision papers</Text>
            </View>
            <ChevronRightIcon color="#94a3b8" size={18} />
          </TouchableOpacity>

          <View style={styles.cardRow}>
            <TouchableOpacity
              style={[styles.quickCard, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
              activeOpacity={0.7}
              onPress={() => router.push('/(tabs)/academics')}
            >
              <View style={[styles.iconWrapper, { backgroundColor: '#dbeafe' }]}>
                <NotesIcon color="#2563eb" size={28} />
              </View>
              <Text style={[styles.quickTitle, isDark && { color: colors.text }]}>Notes PDF</Text>
              <Text style={[styles.quickSub, isDark && { color: colors.mutedText }]}>Lecture notes & study guides</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.quickCard, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
              activeOpacity={0.7}
              onPress={() => router.push('/cat-papers')}
            >
              <View style={[styles.iconWrapper, { backgroundColor: '#fef3c7' }]}>
                <BookIcon color="#d97706" size={28} />
              </View>
              <Text style={[styles.quickTitle, isDark && { color: colors.text }]}>CAT Papers</Text>
              <Text style={[styles.quickSub, isDark && { color: colors.mutedText }]}>Continuous assessment</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.cardRow}>
            <TouchableOpacity
              style={[styles.quickCard, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
              activeOpacity={0.7}
              onPress={() => router.push('/(tabs)/rentals')}
            >
              <View style={[styles.iconWrapper, { backgroundColor: '#dbeafe' }]}>
                <HouseIcon color="#2563eb" size={28} />
              </View>
              <Text style={[styles.quickTitle, isDark && { color: colors.text }]}>Rentals around Stage</Text>
              <Text style={[styles.quickSub, isDark && { color: colors.mutedText }]}>Student housing</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.quickCard, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
              activeOpacity={0.7}
              onPress={() => router.push('/contribute')}
            >
              <View style={[styles.iconWrapper, { backgroundColor: '#f3e8ff' }]}>
                <UploadIcon color="#7c3aed" size={28} />
              </View>
              <Text style={[styles.quickTitle, isDark && { color: colors.text }]}>Add my PDFs</Text>
              <Text style={[styles.quickSub, isDark && { color: colors.mutedText }]}>Upload study materials</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.cardRow}>
            <TouchableOpacity
              style={[styles.quickCard, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
              activeOpacity={0.7}
              onPress={openStudentPortal}
              disabled={!selectedUniversity?.studentPortalUrl && !selectedUniversity?.officialWebsiteUrl}
            >
              <View style={[styles.iconWrapper, { backgroundColor: '#e0f2fe' }]}>
                <GraduationCapIcon color="#0284c7" size={28} />
              </View>
              <Text style={[styles.quickTitle, isDark && { color: colors.text }]}>Student Portal</Text>
              <Text style={[styles.quickSub, isDark && { color: colors.mutedText }]}>{selectedUniversity?.studentPortalUrl ? `Official ${selectedUniversity.shortName} portal` : selectedUniversity?.officialWebsiteUrl ? 'Open official university website' : 'Portal link not yet verified'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.quickCard, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
              activeOpacity={0.7}
              onPress={openLearningPortal}
            >
              <View style={[styles.iconWrapper, { backgroundColor: '#d1fae5' }]}>
                <LaptopIcon color="#059669" size={28} />
              </View>
              <Text style={[styles.quickTitle, isDark && { color: colors.text }]}>
                {selectedUniversity?.elearningPortalUrl
                  ? selectedUniversity.elearningPortalName || `${selectedUniversity.shortName} E-Learning`
                  : 'MUSOMI E-Learning'}
              </Text>
              <Text style={[styles.quickSub, isDark && { color: colors.mutedText }]}>
                {selectedUniversity?.elearningPortalUrl
                  ? 'Online portal & lectures'
                  : `No verified ${selectedUniversity?.shortName || 'university'} link; opening MUSOMI`}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Suggested Materials Section */}
      <View style={styles.suggestedSection}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.headerTitleGroup}>
            <View style={styles.sparkleIconCircle}>
              <SparklesIcon color="#15803d" size={18} />
            </View>
            <View>
              <Text style={[styles.sectionTitleNoMargin, isDark && { color: colors.text }]}>Suggested materials</Text>
              <Text style={[styles.sectionSubtitle, isDark && { color: '#4ade80' }]}>based on your profile</Text>
            </View>
          </View>
        </View>

        {user && !profileComplete ? (
          <View style={[styles.loginPromptCard, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
            <View style={styles.loginPromptIconContainer}>
              <SparklesIcon color="#15803d" size={24} />
            </View>
            <View style={styles.loginPromptTextGroup}>
              <Text style={[styles.loginPromptTitle, isDark && { color: colors.text }]}>Complete profile to get suggested material</Text>
              <Text style={[styles.loginPromptSub, isDark && { color: colors.mutedText }]}>
                Add your course, school/faculty, and year so we can show your best matches.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.loginPromptBtn}
              activeOpacity={0.8}
              onPress={() => router.push('/(tabs)/profile?complete=1')}
            >
              <Text style={styles.loginPromptBtnText}>Complete Profile</Text>
            </TouchableOpacity>
          </View>
        ) : user ? (
          displaySuggestedMaterials.length > 0 ? (
            <>
              <FlatList
                ref={flatListRef}
                data={displaySuggestedMaterials}
                keyExtractor={(item) => item.id}
                horizontal
                showsHorizontalScrollIndicator={false}
                renderItem={renderSuggestedCard}
                contentContainerStyle={styles.suggestedListContent}
                snapToInterval={CARD_WIDTH + CARD_GAP}
                decelerationRate="fast"
                onScrollBeginDrag={handleScrollBegin}
                onScrollEndDrag={handleScrollEnd}
                onMomentumScrollEnd={handleScrollEnd}
                getItemLayout={(_, index) => ({
                  length: CARD_WIDTH + CARD_GAP,
                  offset: (CARD_WIDTH + CARD_GAP) * index,
                  index,
                })}
                onScrollToIndexFailed={(info) => {
                  flatListRef.current?.scrollToOffset({
                    offset: info.index * (CARD_WIDTH + CARD_GAP),
                    animated: true,
                  });
                }}
              />

              {/* Carousel Pagination Dots */}
              <View style={styles.paginationDots}>
                {displaySuggestedMaterials.map((item, index) => (
                  <View
                    key={item.id}
                    style={[
                      styles.dot,
                      index === activeSuggestedIndex ? styles.activeDot : styles.inactiveDot,
                    ]}
                  />
                ))}
              </View>
            </>
          ) : (
            <View style={{ padding: 20, alignItems: 'center', backgroundColor: isDark ? colors.surfaceElevated : '#f8fafc', borderRadius: 12, marginHorizontal: 16, borderWidth: isDark ? 1 : 0, borderColor: colors.border }}>
              <Text style={{ fontSize: 13, color: isDark ? colors.mutedText : '#64748b', fontWeight: '600' }}>No academic materials available yet.</Text>
            </View>
          )
        ) : (
          <View style={[styles.loginPromptCard, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
            <View style={styles.loginPromptIconContainer}>
              <SparklesIcon color="#15803d" size={24} />
            </View>
            <View style={styles.loginPromptTextGroup}>
              <Text style={[styles.loginPromptTitle, isDark && { color: colors.text }]}>Sign in to get suggested materials</Text>
              <Text style={[styles.loginPromptSub, isDark && { color: colors.mutedText }]}>
                Get personalized past papers, CATs, and study notes tailored for your course.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.loginPromptBtn}
              activeOpacity={0.8}
              onPress={() => router.push('/(auth)/login')}
            >
              <Text style={styles.loginPromptBtnText}>Sign In / Register</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* App Footer */}
      <View style={styles.footer}>
        <TouchableOpacity onPress={() => router.push('/privacy')} activeOpacity={0.7}>
          <Text style={styles.footerLink}>Privacy Policy</Text>
        </TouchableOpacity>
        <Text style={styles.footerDivider}>·</Text>
        <TouchableOpacity onPress={() => router.push('/privacy')} activeOpacity={0.7}>
          <Text style={styles.footerLink}>Terms of Use</Text>
        </TouchableOpacity>
        <Text style={styles.footerDivider}>·</Text>
        <TouchableOpacity onPress={() => router.push('/faq')} activeOpacity={0.7}>
          <Text style={styles.footerLink}>Support</Text>
        </TouchableOpacity>
        <Text style={styles.footerDivider}>·</Text>
        <Text style={styles.footerVersion}>{APP_VERSION ? `MConnect v${APP_VERSION}` : 'MConnect'}</Text>
      </View>

      {/* Built-in Portal Viewer Modal with Header & Back Button */}
      <PortalViewerModal
        visible={showPortalModal}
        portal={activePortal}
        onClose={() => setShowPortalModal(false)}
      />

      {/* Complete Profile Reminder Popup Modal */}
      <CompleteProfilePromptModal
        visible={showProfilePromptModal}
        onClose={() => setShowProfilePromptModal(false)}
        onComplete={handleNavigateToCompleteProfile}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc'
  },
  content: {
    padding: 16,
    paddingBottom: 85
  },
  banner: {
    backgroundColor: '#15803d',
    borderRadius: 20,
    padding: 20,
    marginBottom: 24
  },
  welcomeText: {
    fontSize: 20,
    fontWeight: '800',
    color: '#ffffff',
    marginBottom: 4
  },
  bannerSub: {
    fontSize: 13,
    color: '#dcfce7',
    marginBottom: 16
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 4
  },
  searchInput: {
    flex: 1,
    height: 42,
    fontSize: 14,
    color: '#0f172a',
    paddingVertical: 0,
    borderWidth: 0,
    outlineWidth: 0,
    outlineStyle: 'none'
  } as any,
  searchSendBtn: {
    backgroundColor: '#15803d',
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6
  },
  homeSmartSearchBox: {
    marginTop: 10,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3
  },
  homeDidYouMeanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9'
  },
  homeDidYouMeanText: {
    fontSize: 13,
    color: '#334155'
  },
  homeDidYouMeanBold: {
    fontWeight: '700',
    color: '#15803d'
  },
  homeChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8
  },
  homeChip: {
    backgroundColor: '#eff6ff',
    borderColor: '#bfdbfe',
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6
  },
  homeChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1e40af'
  },
  homeInstantSearchJump: {
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9'
  },
  homeInstantSearchJumpText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803d'
  },
  section: {
    marginBottom: 24
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 14
  },
  gridContainer: {
    gap: 12
  },
  cardRow: {
    flexDirection: 'row',
    gap: 12
  },
  quickCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 18,
    alignItems: 'flex-start',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    ...((Platform.OS === 'web' ? { boxShadow: '0px 4px 10px rgba(15, 23, 42, 0.08)' } : {}) as any),
    elevation: 2
  },
  iconWrapper: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14
  },
  quickTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 4
  },
  quickSub: {
    fontSize: 12,
    fontWeight: '500',
    color: '#64748b'
  },
  featureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    ...((Platform.OS === 'web' ? { boxShadow: '0px 4px 10px rgba(15, 23, 42, 0.08)' } : {}) as any),
    elevation: 2,
    gap: 14
  },
  featureCardText: {
    flex: 1
  },
  /* Suggested Materials Section Styles */
  suggestedSection: {
    marginBottom: 24
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  sparkleIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#dcfce7',
    alignItems: 'center',
    justifyContent: 'center'
  },
  sectionTitleNoMargin: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
    lineHeight: 22
  },
  sectionSubtitle: {
    fontSize: 12,
    fontWeight: '600',
    color: '#15803d',
    marginTop: 1
  },
  suggestedListContent: {
    paddingRight: 16,
    gap: CARD_GAP
  },
  suggestedCard: {
    width: CARD_WIDTH,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    ...((Platform.OS === 'web' ? { boxShadow: '0px 4px 10px rgba(15, 23, 42, 0.08)' } : {}) as any),
    elevation: 3
  },
  thumbnailContainer: {
    height: 125,
    width: '100%',
    position: 'relative',
    backgroundColor: '#0f172a'
  },
  thumbnailImage: {
    width: '100%',
    height: '100%'
  },
  thumbnailOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.25)'
  },
  badgeRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  paperTypeBadge: {
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8
  },
  paperTypeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700'
  },
  matchBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    ...((Platform.OS === 'web' ? { boxShadow: '0px 4px 10px rgba(15, 23, 42, 0.08)' } : {}) as any),
  },
  matchText: {
    color: '#15803d',
    fontSize: 10,
    fontWeight: '800'
  },
  cardBody: {
    padding: 14
  },
  cardMeta: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
    lineHeight: 19,
    height: 38,
    marginBottom: 10
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9'
  },
  downloadRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  downloadText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#15803d'
  },
  actionArrow: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#f0fdf4',
    alignItems: 'center',
    justifyContent: 'center'
  },
  paginationDots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 14
  },
  dot: {
    height: 6,
    borderRadius: 3
  },
  activeDot: {
    width: 18,
    backgroundColor: '#15803d'
  },
  inactiveDot: {
    width: 6,
    backgroundColor: '#cbd5e1'
  },
  loginPromptCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    marginHorizontal: 16,
    marginTop: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    ...((Platform.OS === 'web' ? { boxShadow: '0px 4px 10px rgba(15, 23, 42, 0.08)' } : {}) as any),
    elevation: 2
  },
  loginPromptIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#dcfce7',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12
  },
  loginPromptTextGroup: {
    alignItems: 'center',
    marginBottom: 16
  },
  loginPromptTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
    textAlign: 'center',
    marginBottom: 4
  },
  loginPromptSub: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 17,
    paddingHorizontal: 12
  },
  loginPromptBtn: {
    backgroundColor: '#15803d',
    paddingVertical: 10,
    paddingHorizontal: 24,
    borderRadius: 10,
    ...((Platform.OS === 'web' ? { boxShadow: '0px 4px 10px rgba(15, 23, 42, 0.08)' } : {}) as any),
    elevation: 2
  },
  loginPromptBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800'
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 16,
    paddingBottom: 4,
    marginTop: 8
  },
  footerLink: {
    fontSize: 10,
    fontWeight: '500',
    color: '#94a3b8'
  },
  footerDivider: {
    fontSize: 10,
    color: '#cbd5e1'
  },
  footerVersion: {
    fontSize: 10,
    color: '#94a3b8',
    fontWeight: '500'
  }
});
