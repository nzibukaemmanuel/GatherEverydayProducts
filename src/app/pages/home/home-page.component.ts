import { Component } from '@angular/core';
import { HeroComponent } from '../../components/hero/hero.component';
import { CategoriesComponent } from '../../components/categories/categories.component';
import { ProductGridComponent } from '../../components/product-grid/product-grid.component';
import { NewsletterComponent } from '../../components/newsletter/newsletter.component';

@Component({
    selector: 'app-home-page',
    imports: [HeroComponent, CategoriesComponent, ProductGridComponent, NewsletterComponent],
    templateUrl: './home-page.component.html'
})
export class HomePageComponent {}
