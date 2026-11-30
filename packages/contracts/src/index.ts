export const EVENT_CATEGORIES = [
  { id: 'arts', name: 'Arts' },
  { id: 'community', name: 'Community' },
  { id: 'dance', name: 'Dance' },
  { id: 'food', name: 'Food' },
  { id: 'games', name: 'Games' },
  { id: 'markets', name: 'Markets' },
  { id: 'music', name: 'Music' },
  { id: 'outdoors', name: 'Outdoors' },
  { id: 'social', name: 'Social' },
  { id: 'wellness', name: 'Wellness' },
] as const

export const EVENT_CATEGORY_NAMES = EVENT_CATEGORIES.map(({ name }) => name)

export type EventStatus = 'scheduled' | 'cancelled'

export type ParticipationStatus = 'interested' | 'pending_approval' | 'going' | 'declined' | 'withdrawn'

export type AgeRange = 'under_18' | '18_24' | '25_34' | '35_44' | '45_plus'
export type EventSortBy = 'startsAt' | 'createdAt' | 'title'

export type SortOrder = 'asc' | 'desc'

export type MeEventsRole = 'hosted' | 'attending'

export interface EventSummary {
  id: string
  title: string
  description: string
  notes?: string
  startsAt: string
  endsAt?: string
  locationName: string
  /** City used to filter and group event discovery results. */
  city?: string
  address?: string
  latitude?: number | null
  longitude?: number | null
  categoryNames: string[]
  imageUrl?: string
  priceAmount?: number
  capacity?: number
  status: EventStatus
  organizerName: string
  organizerUserId?: string
  /** Count of users with participation status `interested` or `going` (excludes `withdrawn`). */
  participantCount: number
  viewerParticipation?: ParticipationStatus
}

export interface CreateEventRequest {
  title: string
  description: string
  startsAt: string
  endsAt?: string
  locationName: string
  address?: string
  city?: string
  latitude?: number
  longitude?: number
  priceAmount?: number
  capacity?: number
  notes?: string
  categoryNames: string[]
  imageObjectKey?: string
}

export interface UpdateEventRequest {
  title?: string
  description?: string
  startsAt?: string
  endsAt?: string | null
  locationName?: string
  address?: string | null
  city?: string | null
  latitude?: number | null
  longitude?: number | null
  priceAmount?: number | null
  capacity?: number | null
  notes?: string | null
  categoryNames?: string[]
  imageObjectKey?: string | null
}

export interface EventListQuery {
  page?: number
  limit?: number
  search?: string
  category?: string
  startDate?: string
  endDate?: string
  location?: string
  city?: string
  status?: EventStatus
  sortBy?: EventSortBy
  order?: SortOrder
}

export interface PaginatedEvents {
  items: EventSummary[]
  page: number
  limit: number
  total: number
}

export interface SetParticipationRequest {
  status: ParticipationStatus
}

export interface EventParticipant {
  userId: string
  displayName: string
  status: ParticipationStatus
  profileImageUrl?: string
}

export interface EventParticipantsResponse {
  eventId: string
  total: number
  items: EventParticipant[]
}

export interface MeEventsQuery {
  role?: MeEventsRole
  status?: ParticipationStatus
  page?: number
  limit?: number
}

export interface UserProfile {
  id: string
  displayName: string
  affiliation?: string
  ageRange?: AgeRange
  bio?: string
  profileImageUrl?: string
  preferredCategories: string[]
}

export interface ImageResponse {
  imageUrl: string
}

export interface CurrentUserProfile extends UserProfile {
  email: string
  profileCompleted: boolean
}

export interface CreateProfileRequest {
  displayName: string
  affiliation?: string | null
  ageRange?: AgeRange | null
  bio?: string | null
  preferredCategories?: string[]
}

export interface UpdateProfileRequest {
  displayName?: string
  affiliation?: string | null
  ageRange?: AgeRange | null
  bio?: string | null
  preferredCategories?: string[]
}

export interface ProfileValidationResponse {
  valid: true
  profile: CreateProfileRequest & { preferredCategories: string[] }
}

export interface UserEventHistoryResponse {
  items: EventSummary[]
  page: number
  limit: number
  total: number
}

export interface ChatMessage {
  id: string
  conversationId: string
  senderUserId: string
  body: string
  createdAt: string
}

export interface NotificationItem {
  id: string
  kind: 'event_updated' | 'event_cancelled' | 'chat_message'
  eventId?: string
  eventTitle?: string
  conversationId?: string
  message: string
  createdAt: string
  readAt?: string
}

export interface NotificationPage {
  items: NotificationItem[]
  unreadCount: number
  nextCursor?: string
}

export interface ChatMember {
  userId: string
  displayName: string
}

export interface ConversationMessage extends ChatMessage {
  senderDisplayName: string
}

export interface ConversationSummary {
  id: string
  kind: 'event' | 'direct'
  title: string
  eventId?: string
  memberCount: number
  lastMessage?: ConversationMessage
  createdAt: string
  directStatus?: 'pending' | 'accepted' | 'declined'
  directRequestedByUserId?: string
}

export interface MessagePage {
  items: ConversationMessage[]
  nextCursor?: string
}

export interface ConversationDetail extends ConversationSummary {
  members: ChatMember[]
  messages: MessagePage
}

export interface CreateGroupChatRequest { eventId: string; title: string }
export interface UpdateGroupChatEventRequest {
  title: string
  kind: NotificationItem['kind']
}
export type UpdateGroupChatRequest = { status: ParticipationStatus } | UpdateGroupChatEventRequest
export interface UpdateGroupChatResponse {
  conversationId: string
  status?: ParticipationStatus
  conversation?: ConversationDetail
}
export interface SendMessageRequest { conversationId: string; body: string }
export interface ApiError { code: string; message: string }
export type ChatResult<T> = { ok: true; data: T } | { ok: false; error: ApiError }

// Shared by Socket.IO server and client. Authentication travels in handshake.auth.
export interface ChatServerEvents {
  'message:created': (message: ConversationMessage) => void
  'message:deleted': (message: { conversationId: string; messageId: string }) => void
  'conversations:changed': () => void
  'notification:created': (notification: NotificationItem) => void
  'notifications:changed': () => void
}

export interface ChatClientEvents {
  'message:send': (request: SendMessageRequest, ack: (result: ChatResult<ConversationMessage>) => void) => void
}
