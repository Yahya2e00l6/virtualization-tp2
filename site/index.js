const form = document.getElementById('contact');
const result = document.getElementById('result');

form.addEventListener('submit', (event) => {
  event.preventDefault();

  const data = new FormData(form);
  const name = String(data.get('name') || '').trim();
  const email = String(data.get('email') || '').trim();
  const message = String(data.get('message') || '').trim();

  const fail = (text) => {
    result.className = 'bad';
    result.textContent = text;
  };

  if (!name || !email || !message) {
    return fail('All three fields are required.');
  }

  result.className = 'ok';
  result.textContent =
    `Thanks, ${name}.\n` +
    `We'll reply to ${email}.\n` +
    `Message: ${message}`;

  form.reset();
});

