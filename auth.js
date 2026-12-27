// Sign-in and sign-up page.

const $ = id => document.getElementById(id);

function show(panel) {
  $('signin-panel').hidden = panel !== 'signin';
  $('signup-panel').hidden = panel !== 'signup';
  $(`${panel}-email`).focus();
}

function setNotice(id, text = '') {
  $(id).textContent = text;
  $(id).hidden = !text;
}

document.querySelectorAll('[data-show]').forEach(button => {
  button.addEventListener('click', () => show(button.dataset.show));
});

document.querySelectorAll('[data-toggle]').forEach(button => {
  button.addEventListener('click', () => {
    const input = $(button.dataset.toggle);
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    button.textContent = reveal ? 'Hide' : 'Show';
    button.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
  });
});

// Handles the parts both forms share: empty fields, the busy button and errors.
function onSubmit(name, busyText, send) {
  $(`${name}-form`).addEventListener('submit', async event => {
    event.preventDefault();
    const button = $(`${name}-submit`);
    const label = button.textContent;
    const errorId = `${name}-error`;

    setNotice(errorId);
    if (name === 'signin') setNotice('signin-success');

    if ([...event.target.querySelectorAll('input')].some(input => !input.value.trim())) {
      setNotice(errorId, 'Fill in every field.');
      return;
    }

    button.disabled = true;
    button.textContent = busyText;

    try {
      const res = await send();
      if (!res.ok) setNotice(errorId, res.status >= 500 ? 'Something went wrong on our side. Try again in a minute.' : await res.text());
    } catch {
      setNotice(errorId, 'Could not reach the server. Check your connection and try again.');
    }

    button.disabled = false;
    button.textContent = label;
  });
}

function post(path, body) {
  return fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

onSubmit('signin', 'Signing in…', async () => {
  const res = await post('/auth/', {
    email: $('signin-email').value.trim(),
    password: $('signin-pass').value
  });

  if (res.ok) {
    const data = await res.json();
    sessionStorage.setItem('authToken', data.token);
    sessionStorage.setItem('username', data.username);
    window.location.href = '/p2p.html';
  }

  return res;
});

onSubmit('signup', 'Creating account…', async () => {
  const email = $('signup-email').value.trim();
  const res = await post('/user/', {
    email,
    username: $('signup-username').value.trim(),
    password: $('signup-pass').value
  });

  if (res.ok) {
    show('signin');
    $('signin-email').value = email;
    $('signin-pass').focus();
    setNotice('signin-success', 'Account created. Sign in to start chatting.');
  }

  return res;
});
