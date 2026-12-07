import { showIceMessage } from '../../src/components/IceMessageCard';
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  RefreshControl,
  Modal,
  ScrollView,
  Alert
} from 'react-native';
import { useAppNavigation } from '../../src/utils/navigation';
import { useAuth } from '../../src/context/AuthContext';
import { useUniversity } from '../../src/context/UniversityContext';
import { apiRequest } from '../../src/services/api';
import { getShowDemoMaterialsSetting } from '../../src/services/appSettingsService';
import { cacheRentals, getCachedRentals } from '../../src/services/offlineStorage';
import { IHouse, PROPERTY_TYPES, MOI_LOCATIONS, RENTAL_AMENITIES } from '@moi/shared';
import { HouseCard } from '../../src/components/HouseCard';
import { Skeleton } from '../../src/components/Skeleton';
import { EmptyState } from '../../src/components/EmptyState';
import { OfflineState } from '../../src/components/OfflineState';
import { Input } from '../../src/components/Input';
import { Button } from '../../src/components/Button';
import { Badge } from '../../src/components/Badge';
import { useTheme } from '../../src/context/ThemeContext';

import { LocationIcon, PlusIcon, KeyIcon, ShieldCheckIcon, GlobeIcon, HouseIcon, SearchIcon } from '../../src/components/Icons';

const LOCATIONS_LIST = ['All Locations', 'Stage', 'Mabs', 'Viewland', 'Kesses', 'Talai', 'Annex'];

const MOCK_RENTAL_HOUSES: IHouse[] = [
  {
    _id: 'rental_1',
    landlordId: 'landlord_1',
    title: 'Sunrise Haven Bedsitters',
    description: 'Modern spacious bedsitter with fitted kitchen, high speed fiber Wi-Fi, and 24/7 borehole water supply.',
    propertyType: 'bedsetter',
    location: 'Stage',
    locationName: '📍 Stage (2 min to Main Gate)',
    monthlyRent: 4500,
    pricePerMonth: 4500,
    deposit: 4500,
    totalRooms: 12,
    availableRooms: 8,
    phoneContact: '0712345678',
    whatsappContact: '254712345678',
    amenities: ['📶 Fiber WiFi', '💧 Water 24/7', '🔒 Security Guard', '⚡ Tokens'],
    photos: ['https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=600&q=80'],
    status: 'available',
    occupancyStatus: 'available',
    isVerified: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    _id: 'rental_2',
    landlordId: 'landlord_2',
    title: 'Mabs View Heights Single Rooms',
    description: 'Affordable single rooms located right at Mabs stage. Quiet study environment for students.',
    propertyType: 'single_room',
    location: 'Mabs',
    locationName: '📍 Mabs (Near Shopping Center)',
    monthlyRent: 3500,
    pricePerMonth: 3500,
    deposit: 3500,
    totalRooms: 10,
    availableRooms: 2,
    phoneContact: '0798765432',
    whatsappContact: '254798765432',
    amenities: ['💧 Water 24/7', '🔒 Gate Locked 10PM', '⚡ Tokens'],
    photos: ['https://images.unsplash.com/photo-1598928506311-c55ded91a20c?auto=format&fit=crop&w=600&q=80'],
    status: 'available',
    occupancyStatus: 'available',
    isVerified: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    _id: 'rental_3',
    landlordId: 'landlord_3',
    title: 'Kesses Executive Bedsitters',
    description: 'Executive tiled bedsitters with hot instant shower, private balcony, and high security.',
    propertyType: 'bedsetter',
    location: 'Kesses',
    locationName: '📍 Kesses (Opposite Stage)',
    monthlyRent: 5000,
    pricePerMonth: 5000,
    deposit: 5000,
    totalRooms: 15,
    availableRooms: 5,
    phoneContact: '0711223344',
    whatsappContact: '254711223344',
    amenities: ['📶 High Speed WiFi', '🚿 Instant Shower', '💧 Water 24/7', '🔒 CCTV Camera'],
    photos: ['https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=600&q=80'],
    status: 'available',
    occupancyStatus: 'available',
    isVerified: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    _id: 'rental_4',
    landlordId: 'landlord_4',
    title: 'Viewland Park 1-Bedroom Apartments',
    description: 'Spacious 1 bedroom apartment with sitting room, separate kitchen, and balcony view of campus.',
    propertyType: 'one_bedroom',
    location: 'Viewland',
    locationName: '📍 Viewland (View Stage)',
    monthlyRent: 7500,
    pricePerMonth: 7500,
    deposit: 7500,
    totalRooms: 6,
    availableRooms: 1,
    phoneContact: '0722334455',
    whatsappContact: '254722334455',
    amenities: ['📶 WiFi Included', '🛋️ Living Room', '💧 Water 24/7', '🔒 Security Guard'],
    photos: ['https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=600&q=80'],
    status: 'available',
    occupancyStatus: 'available',
    isVerified: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    _id: 'rental_5',
    landlordId: 'landlord_5',
    title: 'Stage Oasis Student Bedsitters',
    description: 'Neat student bedsitters 1 minute walk from Stage. Clean environment and reliable water.',
    propertyType: 'bedsetter',
    location: 'Stage',
    locationName: '📍 Stage (Near Bodaboda Stage)',
    monthlyRent: 4200,
    pricePerMonth: 4200,
    deposit: 4200,
    totalRooms: 8,
    availableRooms: 0,
    phoneContact: '0733445566',
    whatsappContact: '254733445566',
    amenities: ['📶 Free WiFi', '💧 Water Included', '🔒 Night Guard'],
    photos: ['https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=600&q=80'],
    status: 'approved',
    occupancyStatus: 'occupied',
    isVerified: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  },
  {
    _id: 'rental_6',
    landlordId: 'landlord_6',
    title: 'Talai Ridge Single Rooms',
    description: 'Very affordable single rooms in Talai. Perfect for students looking for budget-friendly housing.',
    propertyType: 'single_room',
    location: 'Talai',
    locationName: '📍 Talai (5 min walk to Campus)',
    monthlyRent: 3000,
    pricePerMonth: 3000,
    deposit: 3000,
    totalRooms: 14,
    availableRooms: 6,
    phoneContact: '0744556677',
    whatsappContact: '254744556677',
    amenities: ['💧 Borehole Water', '⚡ Prepaid Tokens'],
    photos: ['https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=600&q=80'],
    status: 'approved',
    occupancyStatus: 'available',
    isVerified: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
];

export default function RentalsScreen() {
  const { isDark, colors } = useTheme();
  const [activeTab, setActiveTab] = useState<'browse' | 'my_listings'>('browse');
  const [houses, setHouses] = useState<IHouse[]>([]);
  const [myListings, setMyListings] = useState<IHouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Filter States
  const [selectedType, setSelectedType] = useState<string>('');
  const [selectedLocation, setSelectedLocation] = useState<string>('All Locations');
  const [maxRent, setMaxRent] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Create Listing Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [propertyType, setPropertyType] = useState<any>('bedsetter');
  const [location, setLocation] = useState<any>(MOI_LOCATIONS[0]);
  const [monthlyRent, setMonthlyRent] = useState('');
  const [deposit, setDeposit] = useState('');
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>(['WiFi', 'Water 24/7']);
  const [photoUrl, setPhotoUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { user } = useAuth();
  const { selectedUniversity } = useUniversity();
  const router = useAppNavigation();

  const isLandlord = user?.roles.includes('landlord') && user?.landlordStatus === 'approved';

  useEffect(() => {
    if (activeTab === 'browse') {
      fetchHouses();
    } else {
      fetchMyListings();
    }
  }, [activeTab, selectedType, selectedLocation]);

  const filterMockData = () => {
    return MOCK_RENTAL_HOUSES.filter((h) => {
      // Filter location
      if (selectedLocation && selectedLocation !== 'All Locations') {
        const locLower = selectedLocation.toLowerCase();
        const houseLoc = (h.location || h.locationName || '').toLowerCase();
        if (!houseLoc.includes(locLower)) return false;
      }
      // Filter room type
      if (selectedType) {
        if (h.propertyType !== selectedType) return false;
      }
      // Filter search query
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const titleMatch = h.title.toLowerCase().includes(q);
        const locMatch = (h.locationName || h.location || '').toLowerCase().includes(q);
        const typeMatch = h.propertyType.toLowerCase().includes(q);
        if (!titleMatch && !locMatch && !typeMatch) return false;
      }
      return true;
    });
  };

  const fetchHouses = async () => {
    setLoading(true);
    setFetchError(false);
    const showDemo = await getShowDemoMaterialsSetting();
    let url = `/houses?limit=30`;
    if (selectedType) url += `&propertyType=${selectedType}`;
    if (selectedLocation && selectedLocation !== 'All Locations') url += `&location=${encodeURIComponent(selectedLocation)}`;
    if (maxRent) url += `&maxRent=${maxRent}`;
    if (searchQuery) url += `&search=${encodeURIComponent(searchQuery)}`;

    const res: any = await apiRequest<any>(url);
    setLoading(false);
    setRefreshing(false);

    if (res.success && res.data && Array.isArray(res.data) && res.data.length > 0) {
      setHouses(res.data as IHouse[]);
      cacheRentals(res.data);
    } else {
      if (showDemo) {
        setHouses(filterMockData());
      } else if (!res.success) {
        const cached = await getCachedRentals();
        if (cached.length > 0) {
          setHouses(cached as IHouse[]);
        } else {
          setFetchError(true);
          setHouses([]);
        }
      } else {
        setHouses([]);
      }
    }
  };

  const fetchMyListings = async () => {
    if (!user) return;
    setLoading(true);
    setFetchError(false);
    const res: any = await apiRequest<any>('/houses/my-listings');
    setLoading(false);
    setRefreshing(false);
    if (res.success && res.data && Array.isArray(res.data)) {
      setMyListings(res.data as IHouse[]);
    } else if (!res.success) {
      setFetchError(true);
    }
  };

  const toggleAmenity = (amenity: string) => {
    if (selectedAmenities.includes(amenity)) {
      setSelectedAmenities(selectedAmenities.filter(a => a !== amenity));
    } else {
      setSelectedAmenities([...selectedAmenities, amenity]);
    }
  };

  const handleCreateListing = async () => {
    if (!title || !description || !monthlyRent || !photoUrl) {
      showIceMessage('Incomplete Form', 'Please provide a title, description, monthly rent, and photo URL.');
      return;
    }

    setSubmitting(true);
    const res = await apiRequest('/houses', {
      method: 'POST',
      body: JSON.stringify({
        title,
        description,
        propertyType,
        location,
        monthlyRent: parseInt(monthlyRent, 10),
        deposit: deposit ? parseInt(deposit, 10) : 0,
        amenities: selectedAmenities,
        photos: [photoUrl]
      })
    });
    setSubmitting(false);

    if (res.success) {
      showIceMessage(
        'Listing Created',
        'Your rental listing has been submitted for administrator review.',
        [{ text: 'OK', onPress: () => {
          setShowCreateModal(false);
          setActiveTab('my_listings');
          fetchMyListings();
        }}]
      );
    } else {
      showIceMessage('Submission Failed', res.error || 'Failed to create listing.');
    }
  };

  return (
    <View style={[styles.container, isDark && { backgroundColor: colors.background }]}>
      <FlatList
        data={houses}
        keyExtractor={(item) => item._id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchHouses(); }} colors={['#15803d']} />
        }
        ListHeaderComponent={
          <View style={{ marginBottom: 14 }}>
            {/* Top Header Action Row with Landlord Portal Small Icon */}
              <View style={[styles.topHeaderRow, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.topHeaderTitle, isDark && { color: colors.text }]}>Available Houses</Text>
                <Text style={[styles.topHeaderSub, isDark && { color: colors.mutedText }]}>
                  Verified student rentals around {selectedUniversity?.name || user?.university || 'your university'}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.landlordIconButton, isDark && { backgroundColor: '#153a2a', borderColor: '#28623f' }]}
                onPress={() => router.push('/landlord-portal')}
                activeOpacity={0.8}
              >
                <KeyIcon color={isDark ? '#4ade80' : '#15803d'} size={16} />
                <Text style={[styles.landlordIconText, isDark && { color: '#86efac' }]}>Landlord Portal</Text>
              </TouchableOpacity>
            </View>

            {/* Search Bar - Full Width with Inline Small Blue Search SVG */}
            <View style={[styles.searchRow, isDark && { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <TextInput
                placeholder="Search Stage, Mabs, Kesses, Bedsitter..."
                placeholderTextColor={isDark ? colors.mutedText : '#94a3b8'}
                value={searchQuery}
                onChangeText={setSearchQuery}
                onSubmitEditing={fetchHouses}
                style={[styles.searchInput, isDark && { backgroundColor: colors.surfaceElevated, borderColor: colors.border, color: colors.text }]}
              />
              <TouchableOpacity style={styles.searchBtn} onPress={fetchHouses} activeOpacity={0.8}>
                <SearchIcon color="#2563eb" size={18} />
              </TouchableOpacity>
            </View>

            {/* Location Filter Chips */}
            <View style={styles.filterSectionHeader}>
              <LocationIcon color={isDark ? colors.mutedText : '#475569'} size={12} />
              <Text style={[styles.filterSectionTitle, isDark && { color: colors.mutedText }]}>Filter by Location</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pillScroll}>
              {LOCATIONS_LIST.map((loc) => {
                const isActive = selectedLocation === loc;
                return (
                  <TouchableOpacity
                    key={loc}
                    style={[styles.locationPill, isDark && { backgroundColor: colors.surface, borderColor: colors.border }, isActive && styles.locationPillActive]}
                    onPress={() => setSelectedLocation(loc)}
                    activeOpacity={0.75}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      {loc === 'All Locations' ? (
                        <GlobeIcon color={isActive ? '#ffffff' : (isDark ? '#4ade80' : '#15803d')} size={12} />
                      ) : (
                        <LocationIcon color={isActive ? '#ffffff' : (isDark ? '#4ade80' : '#15803d')} size={12} />
                      )}
                      <Text style={[styles.locationPillText, isDark && !isActive && { color: colors.text }, isActive && styles.locationPillTextActive]}>
                        {loc}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Property Type Pills */}
            <View style={styles.filterSectionHeader}>
              <HouseIcon color={isDark ? colors.mutedText : '#475569'} size={12} />
              <Text style={[styles.filterSectionTitle, isDark && { color: colors.mutedText }]}>Room Type</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pillScroll}>
              <TouchableOpacity
                style={[styles.pill, isDark && { backgroundColor: colors.surface, borderColor: colors.border }, selectedType === '' && styles.pillActive]}
                onPress={() => setSelectedType('')}
                activeOpacity={0.75}
              >
                <Text style={[styles.pillText, isDark && { color: colors.text }, selectedType === '' && styles.pillTextActive]}>All Types</Text>
              </TouchableOpacity>
              {PROPERTY_TYPES.map((pt) => {
                const pType = pt as string;
                const label =
                  pType === 'bedsetter'
                    ? 'Bedsitter'
                    : pType === 'single_room'
                    ? 'Single Room'
                    : pType === 'one_bedroom'
                    ? '1 Bedroom'
                    : pType.replace('_', ' ');
                return (
                  <TouchableOpacity
                    key={pt}
                    style={[styles.pill, isDark && { backgroundColor: colors.surface, borderColor: colors.border }, selectedType === pt && styles.pillActive]}
                    onPress={() => setSelectedType(selectedType === pt ? '' : pt)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.pillText, isDark && selectedType !== pt && { color: colors.text }, selectedType === pt && styles.pillTextActive]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        }
        renderItem={({ item }) => (
          <HouseCard house={item} onPress={() => router.push(`/house/${item._id}`)} />
        )}
        ListEmptyComponent={
          loading ? (
            <View style={{ gap: 10, marginTop: 12 }}>
              <Skeleton height={180} />
              <Skeleton height={180} />
            </View>
          ) : fetchError ? (
            <OfflineState onRetry={activeTab === 'browse' ? fetchHouses : fetchMyListings} />
          ) : (
            <EmptyState
              title="No Rental Listings Found"
              message="Try clearing location or rent filters to explore available houses around Moi University."
            />
          )
        }
      />

      {/* Create Listing Modal */}
      <Modal visible={showCreateModal} animationType="slide" onRequestClose={() => setShowCreateModal(false)}>
        <ScrollView contentContainerStyle={[styles.modalContent, isDark && { backgroundColor: colors.surface }]} keyboardShouldPersistTaps="handled">
          <View style={[styles.modalHeader, isDark && { borderBottomColor: colors.border }]}>
            <Text style={[styles.modalTitle, isDark && { color: colors.text }]}>Publish House Listing</Text>
            <TouchableOpacity onPress={() => setShowCreateModal(false)}>
              <Text style={[styles.closeBtn, isDark && { color: '#fca5a5' }]}>Close</Text>
            </TouchableOpacity>
          </View>

          <Input label="Listing Title *" placeholder="Modern Tiled Bedsitter near Stage" value={title} onChangeText={setTitle} />
          <Input label="Description *" placeholder="24/7 water, secure gate, separate washroom..." value={description} onChangeText={setDescription} multiline numberOfLines={3} />
          <Input label="Monthly Rent (KES Integer) *" placeholder="4500" value={monthlyRent} onChangeText={setMonthlyRent} keyboardType="numeric" />
          <Input label="Deposit (KES)" placeholder="4500" value={deposit} onChangeText={setDeposit} keyboardType="numeric" />
          <Input label="Photo Image URL *" placeholder="https://res.cloudinary.com/.../house.jpg" value={photoUrl} onChangeText={setPhotoUrl} />

          <Text style={[styles.amenitiesHeader, isDark && { color: colors.text }]}>Amenities</Text>
          <View style={styles.amenitiesGrid}>
            {RENTAL_AMENITIES.map((am) => {
              const selected = selectedAmenities.includes(am);
              return (
                <TouchableOpacity
                  key={am}
                  style={[styles.amenityChip, isDark && !selected && { backgroundColor: colors.surfaceElevated, borderColor: colors.border }, selected && styles.amenityChipSelected]}
                  onPress={() => toggleAmenity(am)}
                >
                  <Text style={[styles.amenityChipText, isDark && !selected && { color: colors.text }, selected && styles.amenityChipTextSelected]}>
                    {selected ? '• ' : ''}{am}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Button title="Submit Listing for Approval" onPress={handleCreateListing} loading={submitting} style={{ marginTop: 20 }} />
        </ScrollView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc'
  },
  tabHeader: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0'
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 14,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent'
  },
  tabBtnActive: {
    borderBottomColor: '#15803d'
  },
  tabBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#64748b'
  },
  tabBtnTextActive: {
    color: '#15803d'
  },
  listContent: {
    padding: 16
  },
  topHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
    backgroundColor: '#ffffff',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    elevation: 2
  },
  topHeaderTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a'
  },
  topHeaderSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2
  },
  landlordIconButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#dcfce7',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#bbf7d0'
  },
  landlordIconText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#15803d'
  },
  searchRow: {
    position: 'relative',
    width: '100%',
    marginBottom: 12
  },
  searchInput: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 14,
    paddingLeft: 14,
    paddingRight: 48,
    paddingVertical: 11,
    fontSize: 14,
    color: '#0f172a',
    outlineStyle: 'none'
  } as any,
  searchBtn: {
    position: 'absolute',
    right: 6,
    top: 6,
    bottom: 6,
    width: 36,
    borderRadius: 10,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#dbeafe',
    justifyContent: 'center',
    alignItems: 'center'
  },
  filterSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 5,
    marginTop: 4
  },
  filterSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.4
  },
  locationPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginRight: 6,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1
  },
  locationPillActive: {
    backgroundColor: '#15803d',
    borderColor: '#15803d'
  },
  locationPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#334155'
  },
  locationPillTextActive: {
    color: '#ffffff'
  },
  pillScroll: {
    flexDirection: 'row',
    marginBottom: 8
  },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginRight: 6,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1
  },
  pillActive: {
    backgroundColor: '#15803d',
    borderColor: '#15803d'
  },
  pillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569'
  },
  pillTextActive: {
    color: '#ffffff'
  },
  landlordBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16
  },
  landlordBannerIcon: {
    fontSize: 24,
    marginRight: 12
  },
  landlordBannerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#166534'
  },
  landlordBannerSub: {
    fontSize: 12,
    color: '#15803d',
    marginTop: 2
  },
  createBtn: {
    backgroundColor: '#15803d',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 16
  },
  createBtnText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 14
  },
  myListingCard: {
    backgroundColor: '#ffffff',
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 12
  },
  myListingHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8
  },
  myListingTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 4
  },
  myListingPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: '#15803d',
    marginBottom: 4
  },
  myListingLoc: {
    fontSize: 12,
    color: '#64748b'
  },
  modalContent: {
    padding: 24,
    backgroundColor: '#ffffff',
    flexGrow: 1
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    paddingBottom: 12
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a'
  },
  closeBtn: {
    fontSize: 14,
    fontWeight: '700',
    color: '#dc2626'
  },
  amenitiesHeader: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginTop: 12,
    marginBottom: 8,
    textTransform: 'uppercase'
  },
  amenitiesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  amenityChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1'
  },
  amenityChipSelected: {
    backgroundColor: '#dcfce7',
    borderColor: '#15803d'
  },
  amenityChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569'
  },
  amenityChipTextSelected: {
    color: '#15803d',
    fontWeight: '700'
  }
});
