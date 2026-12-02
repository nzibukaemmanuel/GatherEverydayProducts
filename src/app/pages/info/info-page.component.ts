import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { INFO_PAGES, InfoPage } from '../../data/info-pages.data';

@Component({
  selector: 'app-info-page',
  imports: [RouterLink],
  templateUrl: './info-page.component.html',
  styleUrl: './info-page.component.css',
})
export class InfoPageComponent {
  readonly page: InfoPage | undefined;

  constructor() {
    const slug = inject(ActivatedRoute).snapshot.data['slug'] as string;
    this.page = INFO_PAGES[slug];
    if (!this.page) void inject(Router).navigateByUrl('/');
  }
}
