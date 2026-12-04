import { AsyncPipe } from '@angular/common';
import { Component, EventEmitter, inject, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../icon/icon.component';
import { MENU_SECTIONS } from '../../data/menu.data';
import { MenuSection } from '../../models/catalog.models';
import { AuthService } from '../../core/auth.service';
import { ProductsService } from '../../core/products.service';

@Component({
    selector: 'app-sidebar-menu',
    imports: [IconComponent, RouterLink, AsyncPipe],
    templateUrl: './sidebar-menu.component.html',
    styleUrl: './sidebar-menu.component.css'
})
export class SidebarMenuComponent implements OnChanges {
  @Input() open = false;
  @Output() closed = new EventEmitter<void>();

  sections: MenuSection[] = MENU_SECTIONS;
  readonly authService = inject(AuthService);
  private readonly productsService = inject(ProductsService);

  /** Each time the menu opens, pick up categories created since (for example by an admin). */
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['open']?.currentValue) this.loadCategories();
  }

  private loadCategories(): void {
    this.productsService.listCategories().subscribe({
      next: (categories) => {
        const known = new Set(MENU_SECTIONS.map((section) => section.categorySlug));
        const extra: MenuSection[] = categories
          .filter((category) => !known.has(category.slug))
          .map((category) => ({ name: category.name, icon: category.icon, categorySlug: category.slug }));
        if (extra.length === 0) {
          this.sections = MENU_SECTIONS;
          return;
        }
        // Put new categories after the last category-backed section, before Bedroom, Journal, Sale...
        let at = 0;
        MENU_SECTIONS.forEach((section, index) => {
          if (section.categorySlug) at = index + 1;
        });
        this.sections = [...MENU_SECTIONS.slice(0, at), ...extra, ...MENU_SECTIONS.slice(at)];
      },
      error: () => (this.sections = MENU_SECTIONS),
    });
  }
  private readonly expanded = new Set<string>();

  isExpanded(name: string): boolean {
    return this.expanded.has(name);
  }

  categoryPath(section: MenuSection): string[] {
    if (section.path) return section.path;
    if (!section.categorySlug) return [];
    return section.categorySlug === 'new-arrivals' ? ['/new-arrivals'] : ['/category', section.categorySlug];
  }

  /** Where a sub-item leads: its category page, or the all-products page when the section has no category. */
  subPath(section: MenuSection): string[] {
    return section.categorySlug ? ['/category', section.categorySlug] : ['/products'];
  }

  /** A section with sub-items opens or closes its list; one without just navigates (or closes the menu). */
  onRowClick(section: MenuSection): void {
    if (section.links?.length) {
      this.toggleExpand(section);
    } else {
      this.close();
    }
  }

  toggleExpand(section: MenuSection): void {
    if (this.expanded.has(section.name)) {
      this.expanded.delete(section.name);
    } else {
      this.expanded.add(section.name);
    }
  }

  close(): void {
    this.closed.emit();
  }
}
