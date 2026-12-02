/**
 * Code disclaimer: The code snippet above is provided as an example to help with your implementation. It may need to be adapted to your environment and configuration. Please review and test it in a safe, non-production environment before deploying.
 *
 * You’re responsible for validating the code, backing up relevant data, and ensuring it meets your security and compliance requirements. Zendesk does not guarantee that example code will work in every environment or support custom code outside the scope of your plan.
 */
/**
 * Browser-side sign-in and Zendesk Messaging orchestration.
 *
 * This file does not sign JWTs or store secrets. It sends credentials to the
 * backend, then supplies Zendesk with a freshly fetched token whenever the
 * Zendesk loginUser callback requests one. After login it applies profile
 * metadata/tags and opens the conversation created by Zendesk authentication.
 */
const loginForm = document.querySelector('#loginForm');
const loginStatus = document.querySelector('#loginStatus');
const pageTitle = document.querySelector('#page-title');
const introCopy = document.querySelector('.intro-copy');
const configuredApiUrl = document.querySelector('meta[name="api-base-url"]')?.content.trim();
const apiBaseUrl = configuredApiUrl || `${window.location.protocol}//${window.location.hostname}:3000`;
// The login request spans asynchronous API and Zendesk callbacks. Keep the
// form locked during that interval so repeated clicks cannot create sessions.
let signInInProgress = false;

// Keep the widget hidden until Zendesk confirms the user identity. The snippet
// may load asynchronously; login also checks that `window.zE` is available.
//--zendesk sdk
if (window.zE) {
  window.zE('messenger', 'close');
  window.zE('messenger', 'hide');
}

/** Write a user-readable status message into the accessible live region. */
const setLoginStatus = (message) => {
  if (loginStatus) loginStatus.textContent = message;
};

/** Disable or enable all form controls while sign-in is in progress. */
const setLoginFormDisabled = (disabled) => {
  loginForm.setAttribute('aria-busy', String(disabled));
  loginForm.querySelectorAll('input, button').forEach((control) => {
    control.disabled = disabled;
  });
};

/**
 * Submit app credentials, establish a backend session, and authenticate with
 * Zendesk. The JWT is fetched from the backend inside Zendesk's token callback
 * so the same code can supply a fresh token when Zendesk requests a refresh.
 */
const login = async (e) => {
  e.preventDefault();

  const username = document.querySelector('#username');
  const email = document.querySelector('#email');
  const password = document.querySelector('#password');
  const signedInUsername = username?.value.trim();

  if (!username?.value.trim() || !email?.value.trim() || !password?.value) {
    setLoginStatus('Enter your username, email, and password.');
    return;
  }
  if (signInInProgress) return;

  signInInProgress = true;
  setLoginFormDisabled(true);
  setLoginStatus('Signing in…');

  try {
    // Remove a previous app session first. This also ensures the next login
    // starts with a fresh identity if the same browser changes users.
    const logoutRequest = await fetch(`${apiBaseUrl}/logout`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!logoutRequest.ok) {
      throw new Error(`Could not end the previous login session (${logoutRequest.status})`);
    }

    const request = await fetch(`${apiBaseUrl}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        username: signedInUsername,
        email: email.value.trim(),
        password: password.value,
      }),
    });

    const response = await request.json();
    if (!request.ok) {
      throw new Error(response.error || `Login failed (${request.status})`);
    }

    if (!window.zE) throw new Error('Zendesk messaging is not available on this page.');

    // Clear any prior Zendesk identity before starting authentication for the
    // account represented by the newly created backend session.
    //--zendesk sdk
    window.zE('messenger', 'logoutUser');
    window.zE(
      'messenger',
      'loginUser',
      async (callback) => {
        // Zendesk calls this for the initial token and may call it again when
        // its session needs a fresh token (for example after a 401 response).
        try {
          const tokenRequest = await fetch(`${apiBaseUrl}/messaging-jwt`, {
            method: 'POST',
            credentials: 'include',
          });
          const tokenResponse = await tokenRequest.json();
          if (!tokenRequest.ok) {
            throw new Error(tokenResponse.error || `Token request failed (${tokenRequest.status})`);
          }
          callback(tokenResponse.token);
        } catch (error) {
          console.error('Could not refresh the Zendesk JWT.', error);
          setLoginStatus(error.message || 'Unable to refresh the Zendesk login. Please sign in again.');
          if (!loginForm.hidden) {
            signInInProgress = false;
            setLoginFormDisabled(false);
          }
        }
      },
      (error) => {
        if (error) {
          signInInProgress = false;
          setLoginFormDisabled(false);
          const details = [error.type, error.reason, error.message].filter(Boolean).join(': ');
          console.error('Zendesk authentication failed.', error);
          setLoginStatus(`Zendesk rejected the login token${details ? ` (${details})` : '.'}`);
          return;
        }

        loginForm.hidden = true;
        pageTitle.textContent = 'You’re signed in';
        introCopy.textContent = 'Your support conversation is opening now.';
        console.log('Zendesk authentication succeeded');
        setLoginStatus('Zendesk authenticated the user. Opening the support conversation…');
        const userMetadata = response.userMetadata;
        if (!userMetadata?.customertype || !userMetadata?.subscriptiontype) {
          setLoginStatus('Authenticated, but customer profile metadata is missing.');
          return;
        }

        // Update the Zendesk profile before revealing the authenticated widget.
        // The guard protects against duplicate SDK callback invocations.
        let messengerOpenRequested = false;
        //--zendesk sdk
        window.zE('messenger', 'updateUser', userMetadata, () => {
          // Ignore repeated callbacks so the messenger is opened only once.
          if (messengerOpenRequested) return;
          messengerOpenRequested = true;
          //--zendesk sdk
          window.zE('messenger:set', 'conversationTags', [
            `customertype_${userMetadata.customertype.toLowerCase()}`,
            `subscriptiontype_${userMetadata.subscriptiontype.toLowerCase()}`,
          ]);

          // Authentication creates the conversation; reveal and open it.
          //--zendesk sdk
          window.zE('messenger', 'show');
          window.zE('messenger', 'open');
        });

        username.value = '';
        email.value = '';
        password.value = '';
      },
    );
  } catch (error) {
    signInInProgress = false;
    console.error('Login failed.', error);
    setLoginStatus(error.message || 'Unable to connect to the login server.');
    setLoginFormDisabled(false);
  }
};

loginForm.addEventListener('submit', login);
