// Trial copy: nobody signs in and nothing leaves the page.
const session = { user: { id: 'trial', email: 'sam@example.com' }, access_token: 'none' }
const no = async () => ({ error: { message: 'This is a trial copy, so that is switched off here.' } })
export const supabase = {
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => ({ error: null }),
    updateUser: no, signInWithPassword: no, signUp: no, resetPasswordForEmail: no,
  },
}
