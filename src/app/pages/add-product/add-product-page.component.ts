import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ProductsService } from '../../core/products.service';
import { Category } from '../../models/catalog.models';
import { MENU_SECTIONS } from '../../data/menu.data';
import { shrinkPhoto } from '../../core/image-resize';

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_PHOTOS = 6;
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
  /** Photos already saved on the product being edited (cover first). */
  existingImages: string[] = [];
  private removedImages: string[] = [];
  /** Photos picked in this session, not uploaded yet. */
  newImages: { file: File; url: string }[] = [];
  readonly maxPhotos = MAX_PHOTOS;

  categories: Category[] = [];
  addingCategory = false;
  newCategoryName = '';
  categoryError: string | null = null;
  creatingCategory = false;
  /** Every sub-section name from the site menu, offered as suggestions. */
  private readonly allSubcategories = MENU_SECTIONS.flatMap((section) => section.links ?? []);

  /** Sub-sections for the chosen category (or all of them when its category has none listed). */
  get subcategoryOptions(): string[] {
    const slug = this.form.controls.category.value;
    const own = MENU_SECTIONS.find((section) => section.categorySlug === slug)?.links;
    return own?.length ? own : this.allSubcategories;
  }
  submitting = false;
  errorMessage: string | null = null;
  imageError: string | null = null;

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
          this.existingImages = product.images?.length ? product.images : product.imageUrl ? [product.imageUrl] : [];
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
    this.newImages.forEach((image) => URL.revokeObjectURL(image.url));
  }

  get photoCount(): number {
    return this.existingImages.length + this.newImages.length;
  }

  removeExisting(url: string): void {
    this.existingImages = this.existingImages.filter((existing) => existing !== url);
    this.removedImages.push(url);
  }

  removeNew(index: number): void {
    const [removed] = this.newImages.splice(index, 1);
    if (removed) URL.revokeObjectURL(removed.url);
  }

  async onImagesChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []);
    input.value = '';
    this.imageError = null;

    for (const original of picked) {
      if (this.photoCount >= MAX_PHOTOS) {
        this.imageError = `A product can have at most ${MAX_PHOTOS} photos.`;
        break;
      }
      if (!IMAGE_TYPES.includes(original.type)) {
        this.imageError = 'Choose JPG, PNG or WebP images.';
        continue;
      }
      // Big phone photos are shrunk here, so a 6 MB photo is accepted and uploads quickly.
      const file = await shrinkPhoto(original);
      if (file.size > MAX_IMAGE_BYTES) {
        this.imageError = `"${original.name}" is too large. Maximum size is 3 MB.`;
        continue;
      }
      this.newImages.push({ file, url: URL.createObjectURL(file) });
    }
  }

  submit(): void {
    if (this.form.invalid || this.photoCount === 0) {
      this.form.markAllAsTouched();
      if (this.photoCount === 0 && !this.imageError) this.imageError = 'Add at least one product photo.';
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
    for (const image of this.newImages) data.append('images', image.file);
    if (this.removedImages.length) data.append('removeImages', JSON.stringify(this.removedImages));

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

}
