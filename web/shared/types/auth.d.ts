declare module '#auth-utils' {
  interface User {
    id: string
    name: string
    email: string
    role: 'user' | 'admin'
  }

  // Server-only data between password check and TOTP verification; 
  // never sent to the client.
  interface SecureSessionData {
    pendingTotpUserId?: string
    // Epoch ms when the password step succeeded; the pending state expires shortly after
    pendingTotpAt?: number
  }
}
