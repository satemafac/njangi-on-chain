// What a member reads when a launch limit refuses them, whether the app saw it
// first (launch-limits.ts) or the contract did (user-error-messages.ts).

export const NOT_INVITED_MESSAGE =
  "This account isn't on the invite list yet. Send your account address to the person who invited you, then try again.";
export const LIMITS_NOT_SET_MESSAGE = "New circles in this coin aren't open yet.";
export const CONTRIBUTION_OVER_LIMIT_MESSAGE =
  'That contribution is above the limit for the first launch. Choose a smaller amount.';
export const CIRCLE_FUNDS_OVER_LIMIT_MESSAGE =
  'This circle would hold more than the first launch allows. Choose a smaller contribution, a smaller deposit or fewer members.';
