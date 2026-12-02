import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ContactService } from '../../core/contact.service';

@Component({
  selector: 'app-contact-page',
  imports: [ReactiveFormsModule],
  templateUrl: './contact-page.component.html',
})
export class ContactPageComponent {
  private readonly fb = inject(FormBuilder);
  private readonly contactService = inject(ContactService);

  form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(100)]],
    email: ['', [Validators.required, Validators.email]],
    message: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(3000)]],
  });

  sending = false;
  successMessage: string | null = null;
  errorMessage: string | null = null;

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.sending = true;
    this.successMessage = this.errorMessage = null;
    this.contactService.send(this.form.getRawValue()).subscribe({
      next: (response) => {
        this.sending = false;
        this.successMessage = response.message;
        this.form.reset();
      },
      error: (err) => {
        this.sending = false;
        this.errorMessage = err.error?.message || 'Could not send your message. Please try again.';
      },
    });
  }
}
