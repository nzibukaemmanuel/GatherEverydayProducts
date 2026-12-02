import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { AuthModalService } from './auth-modal.service';
import { AuthService } from './auth.service';

/** Requires a signed-in customer; guests are sent home with the login modal open. */
export const authGuard: CanActivateFn = () => {
  const router = inject(Router);
  const authModal = inject(AuthModalService);
  return inject(AuthService).currentUser$.pipe(
    map((user) => {
      if (user) return true;
      authModal.openLogin();
      return router.createUrlTree(['/']);
    }),
  );
};
