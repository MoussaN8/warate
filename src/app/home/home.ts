import { ChangeDetectorRef, Component, inject, OnInit } from '@angular/core';
import { PrecheService } from '../services/preche';
import { Observable, BehaviorSubject } from 'rxjs';
import { Preche } from '../model/preche.model';
import { ChipModule } from 'primeng/chip';
import { BottomNavComponent } from '../components/bottom-nav/bottom-nav';
import { Navbar } from '../navbar/navbar';
import { AsyncPipe, NgClass } from '@angular/common';
import { AudioService } from '../services/audio';
import { FormsModule } from '@angular/forms';
import { PrechePlayer } from '../audio/preche-player';
import { toAudioTrack } from '../audio/adapters/preche.adapter';

@Component({
  selector: 'app-home',
  imports: [ChipModule, BottomNavComponent, Navbar, AsyncPipe, NgClass, FormsModule],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class Home implements OnInit {
  precheService = inject(PrecheService);
  audioService = inject(AudioService);
  private prechePlayer = inject(PrechePlayer);
  private cdr = inject(ChangeDetectorRef);
  heroPreche?: Preche;
  currentYear: number = new Date().getFullYear();

  // Données
  allPreches: Preche[] = [];
  filteredPreches: Preche[] = [];
  oustazs: string[] = ['Tous'];

  // Filtres
  searchQuery: string = '';
  selectedOustaz: string = '';
  isLoading: boolean = true;
  errorMessage: string | null = null;

  ngOnInit(): void {
    this.loadPreches();
  }

  /** Charge les prêches depuis Firestore puis applique les filtres en cours. */
  loadPreches(): void {
    this.precheService.getPreches().subscribe({
      next: (data) => {
        this.allPreches = data;

        // Générer la liste d'Oustazs sans doublons et filtrer les valeurs indéfinies
        const uniqueOustazs = Array.from(new Set(data.map((p) => p.oustaz).filter(Boolean)));
        this.oustazs = ['Tous', ...uniqueOustazs];

        // Calcul du heroPreche (Prêche de la semaine)
        if (data && data.length > 0) {
          const dureeRotationJour = 30;
          const millisecondeparJour = 1000 * 60 * 60 * 24;
          const indexActuel = Math.floor(Date.now() / (millisecondeparJour * dureeRotationJour));
          const selectedIndex = indexActuel % data.length;
          this.heroPreche = data[selectedIndex];
        }

        this.applyFilter();
        this.isLoading = false;
        this.errorMessage = null;

        // 3. Forcer la mise à jour du composant dès que les données sont là !
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Erreur lors du chargement des prêches :', err);
        // L'erreur est distinguée de la liste vide : aucun résultat ne doit être
        // interprété comme « aucun prêche trouvé ».
        this.errorMessage = 'Impossible de charger les prêches pour le moment.';
        this.isLoading = false;
      },
    });
  }

  /** Relance le chargement après une erreur explicite. */
  retryLoad(): void {
    this.errorMessage = null;
    // Au début de chaque nouvelle tentative : on repart d'un état de chargement
    // propre, jamais d'une liste vide ou d'une erreur périmée.
    this.isLoading = true;
    this.loadPreches();
  }

  play(preche: Preche): void {
    this.prechePlayer.play(preche);
  }

  /**
   * Demarrage de la lecture via clavier (Entrée/Espace) sur une carte.
   * Les evenements issus d'un controle imbrique sont ignores.
   */
  onCardKeydown(event: KeyboardEvent, preche: Preche): void {
    if (event.target !== event.currentTarget) {
      return;
    }

    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }

    if (event.key === ' ') {
      // Espace : preventDefault evite le scroll de page.
      event.preventDefault();
    }

    this.play(preche);
  }

  toggleHeroPlay(preche: Preche): void {
    this.prechePlayer.play(preche);
  }

  isCurrentPlaying(preche: Preche): boolean {
    return this.audioService.isCurrentTrack(toAudioTrack(preche));
  }

  applyFilter(): void {
    const query = this.searchQuery.trim().toLowerCase();

    this.filteredPreches = this.allPreches.filter((preche) => {
      const matchesQuery =
        !query ||
        preche.titre.toLowerCase().includes(query) ||
        preche.oustaz.toLowerCase().includes(query);

      const matchesOustaz = !this.selectedOustaz || preche.oustaz === this.selectedOustaz;

      return matchesQuery && matchesOustaz;
    });
  }

  selectOustaz(oustaz: string): void {
    this.selectedOustaz = oustaz === 'Tous' ? '' : oustaz;
    this.applyFilter();
  }
}
