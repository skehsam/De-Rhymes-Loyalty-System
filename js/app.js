// ============================================================
// app.js — bootstraps auth, wires nav, routes between views
// ============================================================

const App = {
  currentView: 'dashboard',
  initialized: new Set(), // modules whose event handlers are already wired (never wire twice)
  healthy: new Set(),     // modules that started without error this session
  wired: false,

  // [module name, permission needed to use it]. A module is only started for
  // roles that can actually see its page, so a Staff login never touches
  // audit-log / staff / settings data it has no rights to read.
  MODULES: [
    ['Members', 'manageMembers'],
    ['Classes', 'manageClasses'],
    ['Checkout', 'recordPurchase'],
    ['Redeem', 'redeemPoints'],
    ['Adjust', 'manualAdjustment'],
    ['Settings', 'editLoyaltyRules'],
    ['Transactions', 'viewReports'],
    ['Notifications', 'viewReports'],
    ['Announcements', 'manageAnnouncements'],
    ['Reports', 'viewReports'],
    ['Staff', 'manageStaff'],
    ['AuditView', 'viewAuditLog'],
    ['Dashboard', 'viewDashboard'],
    ['Installments', 'viewInstallments'],
  ],

  async loadAllModules() {
    await Promise.all(this.MODULES.map(async ([name, feature]) => {
      if (!Auth.can(feature)) return;
      if (this.initialized.has(name)) { this.healthy.add(name); return; }
      this.initialized.add(name);
      try {
        await window[name].init();
        this.healthy.add(name);
      } catch (err) {
        // One broken page must never stop the rest of the app from loading.
        console.error(`${name} failed to start`, err);
        Utils.toast(`${name} couldn't load: ${err.message}`, 'error');
      }
    }));
  },

  go(view, opts = {}) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    // A member's profile lives under "Members" in the nav; an installment's
    // detail page lives under "All Installments".
    const navView = view === 'member-profile' ? 'members'
      : view === 'installment-profile' ? 'installments' : view;
    document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === navView));
    const target = document.getElementById('view-' + view);
    if (target) target.classList.add('active');
    this.currentView = view;
    this.closeNav();
    window.scrollTo(0, 0);

    if (opts.skipRefresh) return;
    // Lazy refresh per view so data is current when you land on it.
    const refreshers = {
      dashboard: () => Dashboard.load(),
      members: () => Members.loadList(),
      classes: () => Classes.load(),
      checkout: () => Checkout.reset(opts.memberId),
      transactions: () => Transactions.load(),
      notifications: () => Notifications.load(),
      announcements: () => Announcements.load(),
      reports: () => Reports.load(),
      staff: () => Staff.load(),
      audit: () => AuditView.load(),
      settings: () => Settings.load(),
      'installments-dashboard': () => Installments.loadDashboard(),
      installments: () => Installments.loadList(),
      'installment-payments': () => Installments.loadPaymentsLog(),
      'installment-reports': () => Installments.loadReports(),
    };
    if (refreshers[view]) {
      Promise.resolve()
        .then(refreshers[view])
        .catch(err => { console.error(err); Utils.toast(err.message || 'Could not load this page', 'error'); });
    }
  },

  // ---------- idle sign-out (shared tills: don't leave a session open) ----------
  IDLE_MINUTES: 30,
  idleTimer: null,
  idleExpired: false,
  idleBound: false,

  startIdleTimer() {
    const reset = () => {
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => {
        this.idleExpired = true;
        Auth.logout();
      }, this.IDLE_MINUTES * 60 * 1000);
    };
    if (!this.idleBound) {
      this.idleBound = true;
      let last = 0;
      ['click', 'keydown', 'touchstart', 'mousemove', 'scroll'].forEach(ev =>
        document.addEventListener(ev, () => {
          if (!Auth.currentUser) return;
          const now = Date.now();
          if (now - last > 5000) { last = now; reset(); } // throttle: mousemove fires constantly
        }, { passive: true }));
    }
    reset();
  },
  stopIdleTimer() { clearTimeout(this.idleTimer); },

  // ---------- mobile drawer ----------
  openNav() {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('nav-scrim').classList.add('open');
    document.getElementById('btn-nav-toggle').setAttribute('aria-expanded', 'true');
  },
  closeNav() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('nav-scrim').classList.remove('open');
    document.getElementById('btn-nav-toggle').setAttribute('aria-expanded', 'false');
  },

  closeOverlay(ov) {
    // The scanner has to release the camera, not just hide the modal.
    if (ov.id === 'modal-scanner') Scanner.close();
    else ov.classList.remove('open');
  },

  /** Attach every global handler exactly once (this file runs boot code on every sign-in). */
  wireOnce() {
    if (this.wired) return;
    this.wired = true;

    document.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', () => {
        if (!Auth.can(item.dataset.requires)) return Utils.toast('You don\'t have access to that section', 'error');
        this.go(item.dataset.view);
      });
    });

    document.getElementById('btn-nav-toggle').addEventListener('click', () => {
      document.getElementById('sidebar').classList.contains('open') ? this.closeNav() : this.openNav();
    });
    document.getElementById('nav-scrim').addEventListener('click', () => this.closeNav());

    // Any element marked data-add-member opens the "Add member" form, from any page.
    // data-view-link="checkout" jumps to a page.
    document.addEventListener('click', (e) => {
      const add = e.target.closest('[data-add-member]');
      if (add) { this.closeNav(); Members.openForm(); return; }
      const link = e.target.closest('[data-view-link]');
      if (link) this.go(link.dataset.viewLink);
    });

    document.querySelectorAll('.overlay').forEach(ov => {
      ov.addEventListener('click', (e) => { if (e.target === ov) this.closeOverlay(ov); });
    });
    document.querySelectorAll('.modal-close').forEach(btn => {
      btn.addEventListener('click', () => this.closeOverlay(btn.closest('.overlay')));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const open = document.querySelectorAll('.overlay.open');
      if (open.length) this.closeOverlay(open[open.length - 1]);
      else this.closeNav();
    });
  },
};

// ---------------- Login ----------------
function setLoginMode(mode) {
  Auth.loginMode = mode;
  sessionStorage.setItem('loginMode', mode);
  const customer = mode === 'customer';
  document.getElementById('btn-staff-mode').classList.toggle('active', !customer);
  document.getElementById('btn-customer-mode').classList.toggle('active', customer);
  document.getElementById('login-form').style.display = customer ? 'none' : '';
  document.getElementById('customer-login-form').style.display = customer ? '' : 'none';
  document.getElementById('customer-register-form').style.display = 'none';
  const staffHint = document.getElementById('staff-login-hint');
  if (staffHint) staffHint.style.display = customer ? 'none' : '';
}

document.getElementById('btn-staff-mode').onclick = () => setLoginMode('staff');
document.getElementById('btn-customer-mode').onclick = () => setLoginMode('customer');
document.getElementById('btn-customer-register').onclick = () => {
  document.getElementById('customer-login-form').style.display = 'none';
  document.getElementById('customer-register-form').style.display = '';
};
document.getElementById('btn-customer-back').onclick = () => {
  document.getElementById('customer-register-form').style.display = 'none';
  document.getElementById('customer-login-form').style.display = '';
};

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  setLoginMode('staff');
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  const noteEl = document.getElementById('login-note');
  const button = e.currentTarget.querySelector('button[type="submit"]');
  errEl.textContent = '';
  noteEl.textContent = 'Signing in...';
  button.disabled = true;
  try {
    await Auth.login(email, password);
    noteEl.textContent = 'Sign-in succeeded. Checking your account...';
  } catch (err) {
    const msgs = {
      'auth/invalid-email': 'That email address is not valid.',
      'auth/user-disabled': 'This account has been disabled. Contact De Rhymes staff.',
      'auth/user-not-found': 'No account exists for that email.',
      'auth/wrong-password': 'The email or password is incorrect.',
      'auth/invalid-credential': 'The email or password is incorrect.',
      'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
      'auth/network-request-failed': 'Network problem reaching Firebase. Check your connection.',
      'auth/timeout': 'Sign-in took too long. Check your connection and try again.',
    };
    noteEl.textContent = '';
    errEl.textContent = msgs[err.code] || 'Could not sign in. Check the email and password.';
    if (err.code === 'auth/timeout') auth.signOut().catch(() => {});
  } finally {
    button.disabled = false;
  }
});

document.getElementById('customer-login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  setLoginMode('customer');
  const email = document.getElementById('customer-login-email').value.trim();
  const password = document.getElementById('customer-login-password').value;
  const errEl = document.getElementById('customer-login-error');
  const noteEl = document.getElementById('customer-login-note');
  const button = e.currentTarget.querySelector('button[type="submit"]');
  errEl.textContent = '';
  noteEl.textContent = 'Signing in...';
  button.disabled = true;
  try {
    await Auth.login(email, password);
    noteEl.textContent = 'Sign-in succeeded. Checking your account...';
  } catch (err) {
    const msgs = {
      'auth/invalid-email': 'That email address is not valid.',
      'auth/user-disabled': 'This account has been disabled. Contact De Rhymes staff.',
      'auth/user-not-found': 'No account exists for that email.',
      'auth/wrong-password': 'The email or password is incorrect.',
      'auth/invalid-credential': 'The email or password is incorrect.',
      'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.',
      'auth/network-request-failed': 'Network problem reaching Firebase. Check your connection.',
      'auth/timeout': 'Sign-in took too long. Check your connection and try again.',
    };
    noteEl.textContent = '';
    errEl.textContent = msgs[err.code] || 'Could not sign in. Check the email and password.';
    if (err.code === 'auth/timeout') auth.signOut().catch(() => {});
  } finally {
    button.disabled = false;
  }
});

document.getElementById('customer-register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('customer-register-email').value.trim();
  const password = document.getElementById('customer-register-password').value;
  const confirmation = document.getElementById('customer-register-confirm').value;
  const error = document.getElementById('customer-register-error');
  const note = document.getElementById('customer-register-note');
  error.textContent = '';
  note.textContent = '';
  if (password.length < 8) { error.textContent = 'Use a password with at least 8 characters.'; return; }
  if (password !== confirmation) { error.textContent = 'The passwords do not match.'; return; }
  const button = e.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    await Auth.registerCustomer(email, password);
    document.getElementById('customer-login-email').value = email;
    document.getElementById('customer-register-form').style.display = 'none';
    document.getElementById('customer-login-form').style.display = '';
    document.getElementById('customer-login-note').textContent =
      'Account created. Verify your email using the link we sent, then sign in and connect your member ID.';
  } catch (err) {
    console.error('Customer account creation failed', err);
    error.textContent = err.code === 'auth/email-already-in-use'
      ? 'An account already uses this email. Sign in or reset your password.'
      : (err.message || 'Could not create your account.');
  } finally {
    button.disabled = false;
  }
});

document.getElementById('btn-logout').addEventListener('click', () => Auth.logout());

async function sendPasswordReset(customer) {
  const email = document.getElementById(customer ? 'customer-login-email' : 'login-email').value.trim();
  const errEl = document.getElementById(customer ? 'customer-login-error' : 'login-error');
  const noteEl = document.getElementById(customer ? 'customer-login-note' : 'login-note');
  errEl.textContent = ''; noteEl.textContent = '';
  if (!email) { errEl.textContent = 'Type your email above first, then press "Forgot password?".'; return; }
  try {
    await Auth.resetPassword(email);
    noteEl.textContent = 'If an account exists for that email, a reset link has been sent.';
  } catch (err) {
    console.error('Password reset failed:', err.code, err.message);
    const msgs = {
      'auth/invalid-email': 'That email address isn\'t valid.',
      'auth/network-request-failed': 'Network problem reaching Firebase.',
      'auth/too-many-requests': 'Too many attempts. Wait a few minutes.',
    };
    errEl.textContent = msgs[err.code] || ('Could not send reset email (' + (err.code || err.message) + ')');
  }
}
document.getElementById('btn-forgot').onclick = () => sendPasswordReset(false);
document.getElementById('btn-customer-forgot').onclick = () => sendPasswordReset(true);

// ---------------- Boot ----------------
Auth.init(async (user, err) => {
  if (user && Auth.profile?.role === 'customer') {
    document.getElementById('customer-login-note').textContent = 'Loading your customer account...';
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app').classList.remove('ready');
    document.getElementById('customer-app').classList.add('ready');
    Customer.init();
  } else if (user) {
    document.getElementById('customer-app').classList.remove('ready');
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app').classList.add('ready');
    document.getElementById('login-note').textContent = 'Loading your account...';
    document.getElementById('who-name').textContent = Auth.profile.name || Auth.currentUser.email;
    document.getElementById('who-role').textContent = ROLE_LABEL[Auth.profile.role] || Auth.profile.role;
    App.wireOnce();
    App.startIdleTimer();
    await App.loadAllModules();
    // Dashboard.init() already loaded its data, so don't fetch it twice.
    App.go('dashboard', { skipRefresh: App.healthy.has('Dashboard') });
  } else {
    App.healthy.clear(); // next sign-in must refresh, not show the last user's data
    App.stopIdleTimer();
    document.getElementById('login-note').textContent = '';
    document.getElementById('customer-login-note').textContent = '';
    document.getElementById('login-note').textContent = App.idleExpired
      ? 'You were signed out after ' + App.IDLE_MINUTES + ' minutes of inactivity.' : '';
    App.idleExpired = false;
    document.querySelectorAll('.overlay.open').forEach(ov => ov.classList.remove('open'));
    document.getElementById('customer-app').classList.remove('ready');
    document.getElementById('login-screen').style.display = 'grid';
    document.getElementById('app').classList.remove('ready');
    document.getElementById('customer-login-note').textContent = '';
    if (err) {
      const deactivated = err.code === 'staff/deactivated';
      const customer = Auth.loginMode === 'customer' || err.code === 'customer/email-not-verified';
      if (customer) setLoginMode('customer');
      const errorEl = document.getElementById(customer ? 'customer-login-error' : 'login-error');
      errorEl.textContent = deactivated
        ? 'This account has been deactivated. Please contact a Super Admin.'
        : err.code === 'customer/email-not-verified'
          ? 'Please verify your email using the link we sent, then sign in again.'
          : err.code === 'auth/timeout'
            ? 'Your account check timed out. Check your internet connection and try again.'
            : 'Could not load your account (' + (err.code || err.message) + '). Please try again or contact De Rhymes staff.';
      auth.signOut();
    }
  }
});

if (Auth.loginMode === 'customer') setLoginMode('customer');
window.App = App;