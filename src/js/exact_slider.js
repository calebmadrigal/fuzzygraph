// The display is also the entry point for typing a value, without a permanent second field.
export function editExactValue(button, { read, write, constraints = () => ({}) }) {
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'exact-entry no-spinner';
  input.hidden = true;
  input.required = true;
  input.setAttribute('aria-label', button.getAttribute('aria-label'));
  button.after(input);

  function close(commit, restoreFocus) {
    if (input.hidden) return;
    if (commit && input.checkValidity()) {
      const error = write(input.valueAsNumber);
      if (error && restoreFocus) {
        input.setCustomValidity(error);
        input.reportValidity();
        return;
      }
    } else if (commit && restoreFocus) {
      input.reportValidity();
      return;
    }
    input.hidden = true;
    button.hidden = false;
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button.focus({ preventScroll: true });
  }

  button.classList.add('exact-value');
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', () => {
    const { min = '', max = '', step = 'any' } = constraints();
    Object.assign(input, { min, max, step, value: read() });
    input.inputMode = Number(step) === 1 ? 'numeric' : 'decimal';
    input.setCustomValidity('');
    input.hidden = false;
    button.hidden = true;
    button.setAttribute('aria-expanded', 'true');
    input.focus();
    input.select();
  });
  input.addEventListener('input', () => input.setCustomValidity(''));
  input.addEventListener('blur', () => close(true, false));
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close(event.key === 'Enter', true);
  });
}
