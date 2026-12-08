import { Component, ElementRef, OnInit, QueryList, ViewChildren } from '@angular/core';
import {
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { AuthService } from '../../services/auth/auth.service';
import { UserService } from '../../services/user/user.service';
import { LOGIN_STATUS_GET_CODE } from '../../constants/login';
import { PopupComponent } from '../../components/popup/popup.component';
import { WrapperNoConnectedComponent } from '../../components/wrapper-no-connected/wrapper-no-connected.component';

/**
 * Page de connexion administrateur
 */

@Component({
  standalone: true,
  imports: [
    WrapperNoConnectedComponent,
    PopupComponent,
    FormsModule,
    ReactiveFormsModule,
  ],
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
})
export class LoginPage implements OnInit {
  @ViewChildren('input') inputs: QueryList<ElementRef> =
    new QueryList<ElementRef>();

  /**
   * Message d'erreur de connexion
   */
  errorMessage: string | null = null;
  /**
   * Formulaire
   */
  form = new FormGroup({
    email: new FormControl(),
    password: new FormControl(),
    checkboxPassword: new FormControl(),
  });
  /**
   * Popin to required code
   */
  needToGetCode: string | null = null;

  /**
   * Constructeur
   * @param authService
   * @param userService
   * @param router
   * @param title
   */
  constructor(
    private authService: AuthService,
    private userService: UserService,
    private router: Router,
    private title: Title,
  ) {
    this.title.setTitle('A-Just Admin | Se connecter');
  }

  /**
   * Vérification si l'utilisateur est connecté
   */
  ngOnInit() {
    this.userService.me().then((data) => {
      if (data) {
        this.router.navigate(['/users']);
      }
    });
  }

  /**
   * Demande connexion
   */
  onSubmit() {
    const { email, password } = this.form.value;
    this.errorMessage = null;
    this.authService
      .loginAdmin({ email, password })
      .then((returnLogin) => {
        if (
          returnLogin &&
          returnLogin.data &&
          returnLogin.data.status === LOGIN_STATUS_GET_CODE
        ) {
          this.needToGetCode = returnLogin.data.datas.code || '';
        } else {
          this.router.navigate(['/users']);
        }
      })
      .catch((err) => {
        this.errorMessage = err;
      });
  }

  /**
   * Validation du code 2FA
   * @param action
   * @param input
   */
  onContinuToLogin(action: any, input: any) {
    switch (action.id) {
      case 'connect':
        this.authService
          .completeLogin({ code: input.value })
          .then(() => {
            this.router.navigate(['/users']);
          });
        break;
      default:
        this.needToGetCode = null;
        break;
    }
  }

  /**
   * Permet à l'utilisateur de passer d'un input à un autre avec la touche "Entrée"
   * @param event
   */
  focusNext(event: any) {
    event.preventDefault();
    const inputsArray = this.inputs.toArray();
    const currentIndex = inputsArray.findIndex(
      (input) => input.nativeElement === event.target,
    );
    if (currentIndex > -1 && currentIndex < inputsArray.length - 1) {
      inputsArray[currentIndex + 1].nativeElement.focus();
    }
  }

  /**
   * Empêche la soumission native du formulaire lorsque l'utilisateur presse la touche "Entrée"
   * @param event
   */
  preventSubmit(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
    }
  }
}
