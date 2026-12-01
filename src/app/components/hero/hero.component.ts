import { Component, inject } from '@angular/core';
import { CurrencyService } from '../../core/currency.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-hero',
  standalone: true,
  imports: [IconComponent],
  templateUrl: './hero.component.html',
  styleUrl: './hero.component.css',
})
export class HeroComponent {
  readonly currencyService = inject(CurrencyService);

  scrollToFeatured(): void {
    document.getElementById('featured')?.scrollIntoView({ behavior: 'smooth' });
  }
}
