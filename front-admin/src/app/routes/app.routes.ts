import { Routes } from '@angular/router';
import { authGuard } from './auth.guard';

export const routes: Routes = [
  {
    path: '',
    redirectTo: '/login',
    pathMatch: 'full',
  },
  {
    path: 'login',
    title: 'A-Just Admin | Se connecter',
    loadComponent: () =>
      import('./login/login.page').then((mod) => mod.LoginPage),
  },
  {
    path: 'users',
    title: 'A-Just Admin | Utilisateurs',
    loadComponent: () =>
      import('./users/users.page').then((mod) => mod.UsersPage),
    canActivate: [authGuard],
  },
  {
    path: 'backup-options',
    title: 'A-Just Admin | Temps moyens de référentiel',
    loadComponent: () =>
      import('./backup-options/backup-options.page').then(
        (mod) => mod.BackupOptionsPage,
      ),
    canActivate: [authGuard],
  },
  {
    path: 'referentiel',
    title: 'A-Just Admin | Référentiel',
    loadComponent: () =>
      import('./referentiel/referentiel.page').then(
        (mod) => mod.ReferentielPage,
      ),
    canActivate: [authGuard],
  },
  {
    path: 'imports',
    title: 'A-Just Admin | Imports',
    loadComponent: () =>
      import('./imports/imports.page').then((mod) => mod.ImportsPage),
    canActivate: [authGuard],
  },
  {
    path: 'news',
    title: 'A-Just Admin | Notifications',
    loadComponent: () => import('./news/news.page').then((mod) => mod.NewsPage),
    canActivate: [authGuard],
  },
  {
    path: 'avis',
    title: 'A-Just Admin | Avis',
    loadComponent: () => import('./avis/avis.page').then((mod) => mod.AvisPage),
    canActivate: [authGuard],
  },
  {
    path: 'juridictions',
    title: 'A-Just Admin | Juridictions',
    loadComponent: () =>
      import('./juridictions/juridictions.page').then(
        (mod) => mod.JuridictionsPage,
      ),
    canActivate: [authGuard],
  },
  {
    path: 'yaml-tools',
    title: 'A-Just Admin | Yaml tools',
    loadComponent: () =>
      import('./yaml-tools/yaml-tools.page').then((mod) => mod.YamlToolsPage),
    canActivate: [authGuard],
  },
  {
    path: 'data',
    title: 'A-Just Admin | Data',
    loadComponent: () => import('./data/data.page').then((mod) => mod.DataPage),
    canActivate: [authGuard],
  },
  {
    path: 'groups',
    title: 'A-Just Admin | Groupes de juridictions',
    loadComponent: () =>
      import('./groups/groups.page').then((mod) => mod.GroupsPage),
    canActivate: [authGuard],
  },
];
