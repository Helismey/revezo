export { useScopedFeedback, useClearFeedbackOnChange } from './useScopedFeedback';
export type {
  ScopedFeedback as ScopedFeedbackApi,
  ActionOutcome,
  RunOptions,
  FeedbackOptions,
} from './useScopedFeedback';
export { ScopedFeedback, FieldError } from './ScopedFeedback';
export { scopes, PAGE_SCOPE, feedbackReducer, isInTree } from './feedbackState';
export type { FeedbackScope, FeedbackEntry, FeedbackMap } from './feedbackState';
