import { AbstractControl, ValidationErrors } from '@angular/forms';

/** Mirrors the server rule: at least one letter and one number. */
export function passwordStrength(control: AbstractControl): ValidationErrors | null {
  const value = typeof control.value === 'string' ? control.value : '';
  if (!value) return null;
  return /[A-Za-z]/.test(value) && /\d/.test(value) ? null : { weakPassword: true };
}
