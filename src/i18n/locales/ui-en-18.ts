export const ui18 = {
  chatgptPlan: {
    title: 'ChatGPT plan',
    intro:
      'Sign in with your ChatGPT account to use models with the usage included in your plan, without an API key.',
    privacy:
      "Signing in stores your email, account identifier and sign-in tokens in Obsidian's keychain on this device. Your requests and the note content the agent selects go directly from this computer to OpenAI. Verbex is not made or endorsed by OpenAI.",
    signIn: 'Continue with ChatGPT',
    signInAgain: 'Sign in again',
    cancel: 'Cancel',
    waiting: 'Finish signing in in your browser.',
    account: 'Account: {email}',
    accountUnknown: 'Account without an email',
    using: 'Using ChatGPT plan',
    planNotAllowed:
      'You are signed in, but use of your ChatGPT plan is not allowed. Allow it, or choose a provider that uses an API key.',
    allowPlan: 'Allow plan usage',
    manageUsage: 'Manage usage',
    addModels: 'Add models',
    addAccount: 'Add another account',
    savedAccounts: 'Saved accounts',
    savedAccountItem: '{email} · {id}',
    useAccount: 'Use this account',
    forgetAccount: 'Remove from list',
    signOut: 'Sign out',
    signedOut: 'Signed out of ChatGPT.',
    signedOutUnconfirmed:
      'Signed out on this device, but OpenAI did not confirm it. Disconnect Verbex in your ChatGPT settings.',
    advanced: 'Advanced settings',
    noticeTitle: "You're using your ChatGPT plan",
    noticeBody:
      'Using these models in Verbex counts toward your ChatGPT plan usage. Set a limit for this app under Manage usage.',
    noticeConfirm: 'Got it',
    openSettings: 'Open ChatGPT connection',
    errors: {
      not_connected: 'You are not signed in to ChatGPT. Sign in again.',
      plan_not_allowed:
        'Use of your ChatGPT plan is not allowed. Allow it under ChatGPT plan in settings.',
      usage_limit:
        'You reached the usage limit for this app or your ChatGPT plan. Check it under Manage usage.',
      temporarily_unavailable:
        'Your ChatGPT plan is temporarily unavailable. Try again shortly.',
      unsupported: 'The ChatGPT plan does not support this request.',
      not_eligible:
        'This account or workspace cannot use a ChatGPT plan in apps.',
      token_rejected: 'OpenAI did not accept your sign-in. Sign in again.',
      sign_in_failed: 'Could not finish signing in to ChatGPT. Try again.',
      request_failed: 'The ChatGPT plan request failed.',
    },
  },
}
