import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { NewsletterService } from '../../core/newsletter.service';

@Component({
    selector: 'app-newsletter',
    imports: [ReactiveFormsModule],
    templateUrl: './newsletter.component.html',
    styleUrl: './newsletter.component.css'
})
export class NewsletterComponent {
  private readonly fb = inject(FormBuilder);
  private readonly newsletterService = inject(NewsletterService);

  form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
  });

  submitting = false;
  message: string | null = null;
  failed = false;

  get email() {
    return this.form.controls.email;
  }

  subscribe(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting = true;
    this.message = null;
    this.newsletterService.subscribe(this.email.value).subscribe({
      next: (response) => {
        this.submitting = false;
        this.failed = false;
        this.message = response.message;
        this.form.reset();
      },
      error: (err) => {
        this.submitting = false;
        this.failed = true;
        this.message = err.error?.message || 'Could not subscribe right now. Please try again.';
      },
    });
  }
}
