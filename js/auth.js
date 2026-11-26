// ============================================================
// auth.js — Firebase Auth + role lookup from /staff/{uid}
// Roles: superadmin | manager | staff  (see spec §24)
// ============================================================

const ROLE_LABEL = { superadmin: 'Super Admin', manager: 'Manager', staff: 'Staff' };

const PERMISSIONS = {
  // feature -> roles allowed
  viewDashboard: ['superadmin', 'manager', 'staff'],
  manageMembers: ['superadmin', 'manager', 'staff'],
  recordPurchase: ['superadmin', 'manager', 'staff'],
  redeemPoints: ['superadmin', 'manager', 'staff'],
  manualAdjustment: ['superadmin', 'manager'],
  refund: ['superadmin', 'manager'],
  manageClasses: ['superadmin'],
  editLoyaltyRules: ['superadmin'],
  manageStaff: ['superadmin'],
  viewAuditLog: ['superadmin'],
  viewReports: ['superadmin', 'manager'],
  manageAnnouncements: ['superadmin', 'manager', 'staff'],

  // Installment Payment Management (spec: staff can create/record if permitted,
  // manager can approve corrections, only superadmin/manager can void/correct
  // or manage installment settings / reopen a completed installment).
  viewInstallments: ['superadmin', 'manager', 'staff'],
  recordInstallments: ['superadmin', 'manager', 'staff'],
  correctInstallmentPayments: ['superadmin', 'manager'],
  reopenInstallments: ['superadmin'],
  manageInstallmentSettings: ['superadmin'],
  viewInstallmentReports: ['superadmin', 'manager'],
};

const AuthTimeout = {
  ms: 10000,
  run(promise, message = 'The connection is taking too long. Check your internet connection and try again.') {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(message);
        error.code = 'auth/timeout';
        reject(error);
      }, this.ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  },
};

const Auth = {
  currentUser: null,
  profile: null,
  authGeneration: 0,
  loginMode: sessionStorage.getItem('loginMode') || 'staff',

  can(feature) {
    if (!this.profile) return false;
    return (PERMISSIONS[feature] || []).includes(this.profile.role);
  },

  async login(email, password) {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const cred = await AuthTimeout.run(
          auth.signInWithEmailAndPassword(email, password),
          'Sign-in is taking too long. Check your internet connection and try again.',
        );
        return cred.user;
      } catch (error) {
        lastError = error;
        if (error.code !== 'auth/timeout' && error.code !== 'auth/network-request-failed') throw error;
        if (attempt === 0) await auth.signOut().catch(() => {});
      }
    }
    throw lastError;
  },

  async resetPassword(email) {
    await AuthTimeout.run(auth.sendPasswordResetEmail(email), 'Password reset is taking too long. Check your internet connection and try again.');
  },

  async logout() {
    sessionStorage.removeItem('loginMode');
    this.loginMode = 'staff';
    await auth.signOut();
  },

  async loadProfile(user) {
    let profile = await AuthTimeout.run(
      DB.getStaffProfile(user.uid),
      'Could not confirm your account in time. Check your internet connection and try again.',
    );
    if (!profile) {
      if (!user.emailVerified) {
        const e = new Error('Please verify your email before signing in to the customer portal.');
        e.code = 'customer/email-not-verified';
        throw e;
      }
      const member = await AuthTimeout.run(
        DB.getCustomerMember(user.uid),
        'Could not load your membership in time. Check your internet connection and try again.',
      );
      this.profile = {
        uid: user.uid,
        email: user.email,
        name: member?.fullName || user.email,
        role: 'customer',
        memberId: member?.memberId || null,
      };
      return this.profile;
    }
    if (profile.deactivated === true) {
      const e = new Error('This account has been deactivated.');
      e.code = 'staff/deactivated';
      throw e;
    }
    this.profile = profile;
    return profile;
  },

  async registerCustomer(email, password) {
    let secondary;
    try { secondary = firebase.app('secondary'); }
    catch (e) { secondary = firebase.initializeApp(firebaseConfig, 'secondary'); }
    try {
      const cred = await AuthTimeout.run(
        secondary.auth().createUserWithEmailAndPassword(email, password),
        'Account creation is taking too long. Check your internet connection and try again.',
      );
      await AuthTimeout.run(
        cred.user.sendEmailVerification(),
        'The verification email could not be sent in time. Check your internet connection and try again.',
      );
    } finally {
      await secondary.auth().signOut();
    }
  },

  applyRoleVisibility() {
    document.querySelectorAll('[data-requires]').forEach(el => {
      const feature = el.getAttribute('data-requires');
      el.style.display = this.can(feature) ? '' : 'none';
    });
    // Hide a nav section's heading when none of its links are allowed
    // (otherwise Staff see empty "RECORDS" and "ADMIN" labels).
    document.querySelectorAll('.nav-group').forEach(group => {
      const anyVisible = [...group.querySelectorAll('.nav-item')].some(i => i.style.display !== 'none');
      group.style.display = anyVisible ? '' : 'none';
    });
  },

  init(onReady) {
    auth.onAuthStateChanged(async (user) => {
      const generation = ++this.authGeneration;
      this.currentUser = user;
      if (!user) {
        this.profile = null;
        if (generation !== this.authGeneration) return;
        return onReady(null);
      }
      try {
        await this.loadProfile(user);
        if (generation !== this.authGeneration || auth.currentUser?.uid !== user.uid) return;
        if (this.profile.role !== 'customer') this.applyRoleVisibility();
        onReady(user);
      } catch (err) {
        if (generation !== this.authGeneration || auth.currentUser?.uid !== user.uid) return;
        // Signed in to Firebase but couldn't read/create the staff record
        // (usually Firestore rules not deployed yet). Don't leave a blank screen.
        console.error('Could not load staff profile', err);
        this.profile = null;
        onReady(null, err);
      }
    });
  },
};

window.Auth = Auth;