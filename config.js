// Supabase → Project Settings → API. Both values are safe to publish.
window.SUPRA_CONFIG = {
  supabaseUrl: 'https://mdzngfvdixvzchwwpqng.supabase.co',
  supabaseAnonKey: 'sb_publishable_uVzg6l9bE9G6V6JPG6Asdw_DPcj8dKJ',
  googleSignIn: false, // set to true after enabling Google under Authentication → Providers
  supportEmail: '', // shown on the pricing page and the "get the event pass" panel until online payment exists
  payments: false, // E1: true once the bank checkout's Edge Functions are deployed with the bank's secrets
  operator: '' // who runs Supra, for the terms page, e.g. 'Name Surname, Tbilisi, Georgia'
};
