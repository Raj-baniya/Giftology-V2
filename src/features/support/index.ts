export {
  SupportLauncher,
  type SupportLauncherProps,
} from './components/SupportLauncher';
export {
  SupportDrawer,
  type SupportDrawerContext,
  type SupportDrawerProps,
} from './components/SupportDrawer';
export {
  SupportProductCard,
  type SupportProductCardProps,
} from './components/SupportProductCard';
export {
  CUSTOMER_VISIBLE_SENDER_TYPES,
  extractProductCardsFromMetadata,
  filterCustomerSafeMessages,
  isCustomerVisibleSenderType,
  parseSupportMessageContent,
  type ParsedSupportMessageSegment,
  type SupportProductCardPayload,
} from './lib/supportMessageParser';
export {
  isPdpPath,
  shouldSuppressSupportLauncher,
  type SupportLauncherVisibilityInput,
} from './lib/supportVisibility';
