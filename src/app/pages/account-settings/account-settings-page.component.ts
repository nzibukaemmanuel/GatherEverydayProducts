import { Component, inject, OnInit } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { passwordStrength } from '../../core/password-strength.validator';

@Component({
  selector: 'app-account-settings-page',
  imports: [ReactiveFormsModule],
  templateUrl: './account-settings-page.component.html',
})
export class AccountSettingsPageComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly authService = inject(AuthService);

  email = '';

  profileForm = this.fb.group({ name: ['', [Validators.required, Validators.maxLength(100)]] });
  passwordForm = this.fb.group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.minLength(8), passwordStrength]],
  });

  profileSaving = false;
  profileMessage: string | null = null;
  profileError: string | null = null;
  passwordSaving = false;
  passwordMessage: string | null = null;
  passwordError: string | null = null;

  ngOnInit(): void {
    this.authService.currentUser$.subscribe((user) => {
      if (!user) return;
      this.email = user.email;
      if (!this.profileForm.dirty) this.profileForm.patchValue({ name: user.name });
    });
  }

  saveProfile(): void {
    if (this.profileForm.invalid) {
      this.profileForm.markAllAsTouched();
      return;
    }
    this.profileSaving = true;
    this.profileMessage = this.profileError = null;
    this.authService.updateProfile(this.profileForm.getRawValue().name).subscribe({
      next: () => {
        this.profileSaving = false;
        this.profileForm.markAsPristine();
        this.profileMessage = 'Your name has been updated.';
      },
      error: (err) => {
        this.profileSaving = false;
        this.profileError = err.error?.message || 'Could not update your profile.';
      },
    });
  }

  savePassword(): void {
    if (this.passwordForm.invalid) {
      this.passwordForm.markAllAsTouched();
      return;
    }
    const { currentPassword, newPassword } = this.passwordForm.getRawValue();
    this.passwordSaving = true;
    this.passwordMessage = this.passwordError = null;
    this.authService.changePassword(currentPassword, newPassword).subscribe({
      next: () => {
        this.passwordSaving = false;
        this.passwordForm.reset();
        this.passwordMessage = 'Your password has been changed.';
      },
      error: (err) => {
        this.passwordSaving = false;
        this.passwordError = err.error?.message || 'Could not change your password.';
      },
    });
  }
}
