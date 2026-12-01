import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from './auth.service';

/** Only lets administrators through; everyone else is sent home. The API enforces this too. */
export const adminGuard: CanActivateFn = () => {
  const router = inject(Router);
  return inject(AuthService).currentUser$.pipe(
    map((user) => (user?.isAdmin ? true : router.createUrlTree(['/']))),
  );
};
