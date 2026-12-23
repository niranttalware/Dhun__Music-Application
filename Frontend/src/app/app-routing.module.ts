import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { HomeComponent } from './home/home.component';
import { PlaylistComponent } from './playlist/playlist.component';
import { PlayerComponent } from './player/player.component';
import { LibraryComponent } from './library/library.component';

const routes: Routes = [
  { path: '', component: HomeComponent, title: 'Dhun' },
  { path: 'home', redirectTo: '', pathMatch: 'full' },
  { path: 'playlist/:name', component: PlaylistComponent, title: 'Playlist · Dhun' },
  { path: 'player', component: PlayerComponent, title: 'Now Playing · Dhun' },
  { path: 'library', component: LibraryComponent, title: 'Your Library · Dhun' },
  { path: '**', redirectTo: '' },
];

@NgModule({
  imports: [RouterModule.forRoot(routes, { scrollPositionRestoration: 'enabled' })],
  exports: [RouterModule]
})
export class AppRoutingModule { }
