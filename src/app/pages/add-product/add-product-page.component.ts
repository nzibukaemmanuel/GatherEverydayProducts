import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ProductsService } from '../../core/products.service';
import { Category } from '../../models/catalog.models';

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

@Component({
  selector: 'app-add-product-page',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './add-product-page.component.html',
  styleUrl: './add-product-page.component.css',
})
export class AddProductPageComponent implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly productsService = inject(ProductsService);
  private readonly router = inject(Router);

  categories: Category[] = [];
  submitting = false;
  errorMessage: string | null = null;
  imageError: string | null = null;
  previewUrl: string | null = null;
  private imageFile: File | null = null;

  form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    description: ['', [Validators.required, Validators.maxLength(2000)]],
    category: ['', Validators.required],
    price: [null as number | null, [Validators.required, Validators.min(0.01)]],
    priceRwf: [null as number | null, [Validators.required, Validators.min(1)]],
    badge: ['', Validators.maxLength(20)],
    featured: [false],
  });

  ngOnInit(): void {
    this.productsService.listCategories().subscribe((categories) => (this.categories = categories));
  }

  ngOnDestroy(): void {
    this.revokePreview();
  }

  onImageChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.revokePreview();
    this.imageFile = null;
    this.imageError = null;
    if (!file) return;

    if (!IMAGE_TYPES.includes(file.type)) {
      this.imageError = 'Choose a JPG, PNG or WebP image.';
      input.value = '';
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      this.imageError = 'The photo is too large. Maximum size is 3 MB.';
      input.value = '';
      return;
    }
    this.imageFile = file;
    this.previewUrl = URL.createObjectURL(file);
  }

  submit(): void {
    if (this.form.invalid || !this.imageFile) {
      this.form.markAllAsTouched();
      if (!this.imageFile && !this.imageError) this.imageError = 'Add a product photo.';
      return;
    }

    const value = this.form.getRawValue();
    const data = new FormData();
    data.append('name', value.name);
    data.append('description', value.description);
    data.append('category', value.category);
    data.append('price', String(value.price));
    data.append('priceRwf', String(value.priceRwf));
    data.append('badge', value.badge);
    data.append('featured', String(value.featured));
    data.append('image', this.imageFile);

    this.submitting = true;
    this.errorMessage = null;
    this.productsService.create(data).subscribe({
      next: (product) => {
        void this.router.navigate(['/product', product.sku]);
      },
      error: (err) => {
        this.submitting = false;
        this.errorMessage = err.error?.message || 'Could not add the product. Please try again.';
      },
    });
  }

  private revokePreview(): void {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = null;
  }
}
