import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ProductsService } from '../../core/products.service';
import { Category } from '../../models/catalog.models';
import { MENU_SECTIONS } from '../../data/menu.data';

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

@Component({
    selector: 'app-add-product-page',
    imports: [ReactiveFormsModule, RouterLink],
    templateUrl: './add-product-page.component.html',
    styleUrl: './add-product-page.component.css'
})
export class AddProductPageComponent implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly productsService = inject(ProductsService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** Set when editing an existing product; null when adding a new one. */
  editingSku: string | null = this.route.snapshot.paramMap.get('sku');
  currentImageUrl: string | null = null;

  categories: Category[] = [];
  addingCategory = false;
  newCategoryName = '';
  categoryError: string | null = null;
  creatingCategory = false;
  /** Every sub-section name from the site menu, offered as suggestions. */
  readonly subcategoryOptions = MENU_SECTIONS.flatMap((section) => section.links ?? []);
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
    subcategory: ['', Validators.maxLength(60)],
    stock: [0, [Validators.required, Validators.min(0), Validators.pattern(/^\d+$/)]],
    featured: [false],
  });

  ngOnInit(): void {
    this.productsService.listCategories().subscribe((categories) => (this.categories = categories));
    if (this.editingSku) {
      this.productsService.getBySku(this.editingSku).subscribe({
        next: (product) => {
          this.currentImageUrl = product.imageUrl ?? null;
          this.form.patchValue({
            name: product.name,
            description: product.description ?? '',
            category: product.category ?? '',
            price: product.price,
            priceRwf: product.priceRwf,
            badge: product.badge ?? '',
            subcategory: product.subcategory ?? '',
            stock: product.stock ?? 0,
            featured: !!(product as { featured?: number }).featured,
          });
        },
        error: () => (this.errorMessage = 'Could not load that product.'),
      });
    }
  }

  createCategory(): void {
    const name = this.newCategoryName.trim();
    if (name.length < 2) {
      this.categoryError = 'Enter a category name.';
      return;
    }
    this.creatingCategory = true;
    this.categoryError = null;
    this.productsService.createCategory(name).subscribe({
      next: (category) => {
        this.categories = [...this.categories, category].sort((a, b) => a.name.localeCompare(b.name));
        this.form.patchValue({ category: category.slug });
        this.newCategoryName = '';
        this.addingCategory = false;
        this.creatingCategory = false;
      },
      error: (error: { error?: { error?: string; message?: string } }) => {
        this.categoryError = error.error?.error ?? error.error?.message ?? 'Could not create the category.';
        this.creatingCategory = false;
      },
    });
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
    const needsImage = !this.editingSku;
    if (this.form.invalid || (needsImage && !this.imageFile)) {
      this.form.markAllAsTouched();
      if (needsImage && !this.imageFile && !this.imageError) this.imageError = 'Add a product photo.';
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
    data.append('subcategory', value.subcategory);
    data.append('stock', String(value.stock));
    data.append('featured', String(value.featured));
    if (this.imageFile) data.append('image', this.imageFile);

    this.submitting = true;
    this.errorMessage = null;
    const request = this.editingSku
      ? this.productsService.update(this.editingSku, data)
      : this.productsService.create(data);
    request.subscribe({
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
