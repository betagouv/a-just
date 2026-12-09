import {
  AfterViewInit,
  ApplicationRef,
  Component,
  computed,
  effect,
  ElementRef,
  EventEmitter,
  HostBinding,
  inject,
  Input,
  OnDestroy,
  Output,
  signal,
  TemplateRef,
  ViewChild,
} from '@angular/core'
import * as Sentry from '@sentry/browser'
import { ActivatedRoute, Router, RouterLink } from '@angular/router'
import html2canvas from 'html2canvas'
import jsPDF from 'jspdf'
import { uniqBy } from 'lodash'
import { ActionsInterface, PopupComponent } from '../popup/popup.component'
import { Title } from '@angular/platform-browser'
import { NewsComponent } from './news/news.component'
import { FeedbackBannerComponent } from './feedback-banner/feedback-banner.component'
import { MainClass } from '../../libs/main-class'
import { DocumentationInterface } from '../../interfaces/documentation'
import { DateSelectorinterface } from '../../interfaces/date'
import { BackupInterface } from '../../interfaces/backup'
import { JuridictionGroupInterface } from '../../interfaces/juridictions.interface'
import {
  CALCULATE_DOWNLOAD_URL,
  DATA_GITBOOK,
  DATA_GITBOOK_CA,
  DOCUMENTATION_URL,
  DOCUMENTATION_URL_CA,
  IMPORT_ETP_TEMPLATE,
  IMPORT_ETP_TEMPLATE_CA,
  NOMENCLATURE_DOWNLOAD_URL,
  NOMENCLATURE_DOWNLOAD_URL_CA,
  NOMENCLATURE_DROIT_LOCAL_DOWNLOAD_URL,
} from '../../constants/documentation'
import { UserService } from '../../services/user/user.service'
import { HumanResourceService } from '../../services/human-resource/human-resource.service'
import { AppService } from '../../services/app/app.service'
import { ServerService } from '../../services/http-server/server.service'
import { ActivitiesService } from '../../services/activities/activities.service'
import { UserInterface } from '../../interfaces/user-interface'
import { addHTML } from '../../utils/js-pdf'
import { waitForViewReady } from '../../utils/wait-for-view-ready'
import { MatIconModule } from '@angular/material/icon'
import { CommonModule } from '@angular/common'
import { TextEditorComponent } from '../text-editor/text-editor.component'
import { SanitizeResourceUrlPipe } from '../../pipes/sanitize-resource-url/sanitize-resource-url.pipe'
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu'
import { HelpButtonComponent } from '../help-button/help-button.component'
import { DateSelectComponent } from '../date-select/date-select.component'
import { MatProgressBarModule } from '@angular/material/progress-bar'
import { BackButtonComponent } from '../back-button/back-button.component'
import { ReferentielService } from '../../services/referentiel/referentiel.service'
import { ExcelService } from '../../services/excel/excel.service'
import { KPIService } from '../../services/kpi/kpi.service'
import { REQUEST_USER_MANUAL, REQUET_HELP_PAGE } from '../../constants/log-codes'
import { findHelpCenter } from '../../utils/help-center'
import { TourButtonComponent } from '../tour-button/tour-button.component'
import { IntroJSStep, TourService } from '../../services/tour/tour.service'
import { PopinFeedbackComponent } from './popin-feedback/popin-feedback.component'
import { LogoutPopupComponent } from '../logout-popup/logout-popup.component'
import { FeedbackService } from '../../services/feedback/feedback.service'
import { arrondissementLabel as formatArrondissementLabel, formatGroupLabel as formatArrondissementName } from '../../utils/arrondissement'

type SidebarTool =
  | { kind: 'page'; label: string; path: string }
  | { kind: 'document'; label: string; id: 'guide-utilisateur' | 'nomenclature' | 'data-book' }
  | { kind: 'download'; label: string; id: 'calculatrice' | 'fiche-agent' }

/**
 * Interface de génération d'un commentaire
 */
interface ExportPDFInterface {
  /**
   * Nom du fichier d'export
   */
  filename: string
  /**
   * Prend en compte le header pour l'export
   */
  header: boolean
  /**
   * Ajoute un text dans la page d'intro de l'export
   */
  exportName: string
  /**
   * Show hide popup
   */
  noPopup?: boolean
}

/**
 * Composent de mise en page en mode connecté
 */

@Component({
  selector: 'aj-wrapper',
  standalone: true,
  imports: [
    NewsComponent,
    FeedbackBannerComponent,
    PopinFeedbackComponent,
    LogoutPopupComponent,
    MatIconModule,
    CommonModule,
    PopupComponent,
    TextEditorComponent,
    SanitizeResourceUrlPipe,
    MatMenuModule,
    RouterLink,
    HelpButtonComponent,
    DateSelectComponent,
    MatProgressBarModule,
    BackButtonComponent,
    TourButtonComponent,
  ],
  templateUrl: './wrapper.component.html',
  styleUrls: ['./wrapper.component.scss'],
  host: { '(document:keydown.escape)': 'onSidebarEscape($event)' },
})
export class WrapperComponent extends MainClass implements OnDestroy, AfterViewInit {
  router = inject(Router)
  route = inject(ActivatedRoute)
  userService = inject(UserService)
  humanResourceService = inject(HumanResourceService)
  appService = inject(AppService)
  readonly isPeeking = signal(false)
  readonly sidebarExpanded = computed(() => this.appService.isMenuOpen() || this.isPeeking())
  @ViewChild('toolsButton') private toolsButton?: ElementRef<HTMLButtonElement>
  private peekTimer?: ReturnType<typeof setTimeout>
  private peekFocusOrigin?: HTMLElement
  private activeSidebarMenu?: MatMenuTrigger
  private restoringSidebarFocus = false
  titlePlatform = inject(Title)
  activitiesService = inject(ActivitiesService)
  serverService = inject(ServerService)
  excelService = inject(ExcelService)
  /**
   * Service de log des KPIs
   */
  kPIService = inject(KPIService)
  /**
   * Service to referentiel
   */
  referentielService = inject(ReferentielService)
  feedbackService = inject(FeedbackService)
  tourService = inject(TourService)
  appRef = inject(ApplicationRef)

  /**
   * DOM qui pointe sur le conteneur
   */
  @ViewChild('contener') contener: ElementRef<HTMLElement> | null = null
  /**
   * DOM qui pointe sur la news
   */
  @ViewChild('news') news: NewsComponent | null = null
  /**
   * DOM qui pointe sur la bannière d'avis
   */
  @ViewChild('feedbackBanner') feedbackBanner: FeedbackBannerComponent | null = null
  /**
   * DOM qui pointe sur le content
   */
  @ViewChild('content') content: ElementRef<HTMLElement> | null = null
  /**
   * Attache de la css print pour formater la page quand elle est activé
   */
  @HostBinding('class.print') duringPrint: boolean = false
  /**
   * Class css dit sur c'est le mode dark
   */
  @Input() @HostBinding('class.dark-screen') isDarkScreen = false
  /**
   * Paramétrage d'un ng-template pour les boutons
   */
  @Input() actionTemplate: TemplateRef<any> | undefined
  /**
   * Paramétrage d'un ng-template pour les boutons (partie bottom du header)
   */
  @Input() actionTemplateBottom: TemplateRef<any> | undefined
  /**
   * Parmétrage d'un ng-template pour le titre et remplace le titre normal
   */
  @Input() titleTemplate: TemplateRef<any> | undefined
  /**
   * Parmétrage au niveau des boutons d'actions en haut à gauche
   */
  @Input() actionsLeftTemplate: TemplateRef<any> | undefined
  /**
   * Parmétrage au niveau des boutons d'actions en haut à droite
   */
  @Input() actionsRightTemplate: TemplateRef<any> | undefined
  /**
   * Titre de page
   */
  @Input() title: string = ''
  /**
   * Sous titre de page
   */
  @Input() subtitle: string = ''
  /**
   * Nom complémentaire en sous titre
   */
  @Input() subtitleName: string = ''
  /**
   * Paramétrage d'un ng-template pour surcharger le sous titre
   */
  @Input() subtitleTemplate: TemplateRef<any> | undefined | null
  /**
   * Ajout d'un bouton "back" avec un url
   */
  @Input() backUrl: string = ''
  /**
   * Ajouter d'une ancre sur le lien de retour
   */
  @Input() backAnchor: string | undefined
  /**
   * Suppresion de la marge gauche
   */
  @Input() alignLeft: boolean | undefined
  /**
   * Affiche un loader ou non
   */
  @Input() isLoading: boolean = false
  /**
   * Affiche une bulle d'aide avec une doc derriere
   */
  @Input() documentation: DocumentationInterface | undefined | null
  /**
   * Affichage d'un calendreier pour choisir un mois de données à affihcer sur l'écran des données d'activités
   */
  @Input() dateSelector: DateSelectorinterface | undefined
  /**
   * Output pour recharger la page
   */
  @Output() pageSelected = new EventEmitter<string>()
  /**
   * Tours à afficher
   */
  @Input() tours: IntroJSStep[] = []
  /**
   * Doc d'aide à afficher
   */
  documentationToShow: DocumentationInterface | undefined
  /**
   * Popup open
   */
  popin = false
  /**
   * Popup d'avis utilisateur
   */
  showFeedbackPopup = false
  /**
   * Padding haut du contenu pour les bannières
   */
  topPadding = 0
  /**
   * Dit si le paneau d'aide est visible ou non
   */
  panelHelper: boolean = false
  /**
   * Récupération du numéro de version de l'app
   */
  versionNumber: string = import.meta.env.NG_APP_VERSION
  /**
   * Juridiction sélectionnée
   */
  hrBackup: BackupInterface | undefined
  /**
   * Id de juridiction sélectionnée
   */
  hrBackupId: number | null = null
  /**
   * Liste des juridictions à disposition de l'utilisateur
   */
  hrBackups: BackupInterface[] = []
  /**
   * URL de la documentation
   */
  DOCUMENTATION_URL = DOCUMENTATION_URL
  /**
   * URL de la doc de la calculatrice pour le calcul des ETP
   */
  CALCULATE_DOWNLOAD_URL = CALCULATE_DOWNLOAD_URL
  /**
   * Menu de gauche
   */
  menu = signal<{ label: string; path: string; icon: string }[]>([])
  /**
   * Answer of question
   */
  promptComment: boolean = false
  /**
   * Export PDF temp var
   */
  exportPDFTemp: ExportPDFInterface | null = null
  /**
   * Quill editor
   */
  quillEditor: any = null
  /**
   * Promise resolve export
   */
  exportAsPdfPromiseResolve: Function | null = null
  /**
   * Ouverture du menu
   */
  openTools: boolean = false
  readonly sidebarTools = computed<SidebarTool[]>(() => {
    const tools: SidebarTool[] = [
      { kind: 'document', id: 'guide-utilisateur', label: 'Le guide utilisateur' },
      { kind: 'document', id: 'nomenclature', label: 'La nomenclature' },
      { kind: 'document', id: 'data-book', label: 'Le data-book' },
      { kind: 'download', id: 'calculatrice', label: 'La calculatrice' },
    ]
    const complete = this.referentielService.referentielIsComplete()
    if (complete && (this.userService.canViewVentilation() || this.userService.canViewActivities())) {
      tools.push({ kind: 'page', path: '/dashboard', label: 'Les extracteurs' })
    }
    tools.push({ kind: 'download', id: 'fiche-agent', label: 'Modèle de feuille de temps' })
    if (complete) {
      tools.push({ kind: 'page', path: '/temps-moyens', label: 'Référentiels de temps moyens' })
    }
    return tools
  })
  /**
   * Fonction pour trouver le centre d'aide url
   */
  findHelpCenter = findHelpCenter
  /**
   * Dit si le paneau d'aide est visible ou non
   */
  helpSectionVisible: boolean = false
  private feedbackAutoPopupChecked = false

  /**
   * Constructeur
   * @param authService
   * @param router
   * @param userService
   * @param humanResourceService
   * @param appService
   * @param activitiesService
   */
  constructor() {
    super()

    effect(() => {
      this.appService.isMenuOpen()
      this.dismissPeek()
      this.activeSidebarMenu?.closeMenu()
    })

    effect(() => {
      this.userService.userS()
      this.updateMenu()
    })

    this.appService.appLoading.next(true)
    this.watch(
      this.userService.user.subscribe((u) => {
        if (u) {
          if (!this.feedbackAutoPopupChecked) {
            this.feedbackAutoPopupChecked = true
            this.tryAutoShowFeedbackPopup()
          }
        } else {
          this.feedbackAutoPopupChecked = false
        }
      }),
    )

    this.watch(
      this.humanResourceService.backups.subscribe((backups) => {
        this.hrBackups = uniqBy(backups, 'id')

        this.hrBackup = this.hrBackups.find((b) => b.id === this.hrBackupId)
        if (backups.length) this.appService.appLoading.next(false)
      }),
    )

    this.watch(
      this.humanResourceService.backupId.subscribe((backupId) => {
        this.hrBackupId = backupId
        this.hrBackup = this.hrBackups.find((b) => b.id === backupId)
      }),
    )

    // Keep Sentry tag in sync with selected juridiction title
    this.watch(
      this.humanResourceService.hrBackup.subscribe((bk) => {
        const title = bk?.label?.toString().trim()
        if (title) {
          Sentry.setTag('juridiction_title', title)
        }
      }),
    )

    if (this.route.snapshot.queryParams['b']) {
      this.backUrl = `/${this.route.snapshot.queryParams['b']}`
    }
  }

  /**
   * On Changes titles
   */
  ngOnChanges() {
    this.titlePlatform.setTitle((this.userService.isCa() ? 'A-Just CA | ' : 'A-Just TJ | ') + this.title)
  }

  /**
   * A la destruction du composant supprimer les watcher
   */
  ngOnDestroy() {
    clearTimeout(this.peekTimer)
    this.appService.scrollPosition.set(0)
    this.watcherDestroy()
  }

  /**
   * Bouton déconnecter
   */
  onDisconnect() {
    this.router.navigate(['/logout'])
  }

  openLogoutPopin() {
    if (this.tourService.intro) {
      this.tourService.intro.exit()
    }
    this.popin = true
  }

  onSelectAction(event: any) {
    this.onDisconnect()
  }

  /**
   * Mise à jour du menu qui affiche les pages accéssibles
   * @param user
   */
  updateMenu() {
    this.menu.set(this.userService.getAllUserPageUrl())
  }

  /**
   * Retourne si un url est le même que celui de la page actuelle
   * @param item
   * @returns
   */
  isSelected(item: { path: string }) {
    const path = this.router.url.split(/[/?#]/)[1]
    return item.path.replace(/^\//, '') === path ||
      (item.path === 'ventilations' && path === 'resource-humaine') ||
      (item.path === 'simulateur' && (path === 'simulateur-sans-donnees' || path === 'reaffectateur'))
  }

  isToolPageSelected() {
    return this.sidebarTools().some((tool) => tool.kind === 'page' && this.isSelected(tool))
  }

  /**
   * Format de l'arrondissement en fonction du nom
   * d'
   * de
   * du
   */
  formatGroupLabel(group: { label?: string } | null | undefined) {
    return formatArrondissementName(group)
  }

  /**
   * Identifiant de workspace d'un arrondissement (négatif pour le distinguer d'une juridiction)
   */
  groupWorkspaceId(group: JuridictionGroupInterface) {
    return -(group.id || 0)
  }

  /**
   * Nom de l'arrondissement, sans le préfixe "Arrondissement"
   */
  arrondissementName(group: JuridictionGroupInterface | null | undefined) {
    return this.formatGroupLabel(group)
  }

  /**
   * Intitulé d'un arrondissement dans le menu : "Arrondissement" + nom
   */
  arrondissementLabel(group: JuridictionGroupInterface | null | undefined) {
    return formatArrondissementLabel(group, this.userService.isTJ())
  }

  /**
   * Changement de la juridiction.
   * Le ventilateur et la fiche agent restent sur leur URL, rechargés avec la nouvelle juridiction.
   * Les autres pages reviennent au panorama.
   * @param id
   */
  onChangeHRBackup(id: number) {
    this.humanResourceService.backupId.next(id)
    const path = this.router.url.split(/[?#]/)[0]
    if (path === '/ventilations' || path.startsWith('/resource-humaine/')) {
      // L'effet qui écrit le backup dans le localStorage n'a pas encore tourné : on le pose avant le rechargement.
      localStorage.setItem('backupId', String(id))
      window.location.reload()
      return
    }
    this.router.navigate(['/panorama'])
  }

  /**
   * Export PDF du contenu et aussi au besoin du header
   * @param filename
   * @param header
   * @returns
   */
  async exportAsPdf(
    filename: string,
    header: boolean = true,
    promptComment: boolean = false,
    exportName: string | null = null,
    noPopup: boolean = false,
  ): Promise<any> {
    this.exportPDFTemp = {
      filename,
      header,
      exportName: exportName || '',
      noPopup,
    }

    const newPro = new Promise((resolve) => {
      this.exportAsPdfPromiseResolve = resolve
    })

    if (promptComment) {
      this.promptComment = true
    } else {
      this.askExportAsPdf()
    }

    return newPro
  }

  /**
   * Export PDF du contenu et aussi au besoin du header
   * @param comment
   * @returns
   */
  async askExportAsPdf(comment?: string): Promise<any> {
    if (!this.exportPDFTemp || !this.exportAsPdfPromiseResolve) {
      return
    }

    const { header, filename, exportName, noPopup } = this.exportPDFTemp
    this.duringPrint = true

    const element = this[header ? 'contener' : 'content']?.nativeElement

    if (!element) {
      this.exportAsPdfPromiseResolve(true)
      return
    }

    document.body.classList.add('remove-height')
    document.body.classList.add('on-print')
    if (!noPopup)
      this.appService.alert.next({
        text: "Le téléchargement va démarrer : cette opération peut, selon votre ordinateur, prendre plusieurs secondes. Merci de patienter jusqu'à l'ouverture de votre fenêtre de téléchargement.",
      })

    const resolveExport = this.exportAsPdfPromiseResolve

    try {
      await waitForViewReady(this.appRef)

      const canvas = await html2canvas(element, {
        scale: 1.5,
      })
      var width = canvas.width
      var height = canvas.height
      var doc

      if (comment) {
        const mainHtmlContainer = document.createElement('div')
        mainHtmlContainer.style.position = 'absolute'
        mainHtmlContainer.style.left = '200%'
        mainHtmlContainer.style.width = '400px'

        const htmlContainer = document.createElement('div')
        htmlContainer.style.position = 'relative'
        htmlContainer.style.padding = '16px 32px 32px 32px'

        const logo = document.createElement('img')
        logo.src = '/assets/icons/logos/white-192x192.png'
        logo.style.width = '50px'
        logo.style.height = '50px'
        logo.style.position = 'absolute'
        logo.style.top = '20px'
        logo.style.left = '30px'

        const title = document.createElement('p')
        title.style.fontSize = '18px'
        title.style.textAlign = 'left'
        title.style.fontFamily = 'Helvetica'
        title.style.marginTop = '64px'
        title.style.fontWeight = 'bold'
        title.innerHTML = exportName || ''

        const pCom = document.createElement('p')
        pCom.style.marginTop = '32px'
        pCom.style.fontSize = '14px'
        pCom.style.textAlign = 'left'
        pCom.style.fontFamily = 'Helvetica'
        pCom.innerHTML = 'Commentaire :'

        const commentDom = document.createElement('p')
        commentDom.style.fontSize = '10px'
        commentDom.style.textAlign = 'left'
        commentDom.style.fontFamily = 'Helvetica'
        commentDom.classList.add('p-with-child-Helvetica')
        comment = comment || ''
        if (comment.includes('<ol>')) {
          comment = comment.replace(/<ol>/gm, '<ul>')
          comment = comment.replace(/<\/ol>/gm, '</ul>')
          comment = comment.replace(/<span class="ql-ui" contenteditable="false"><\/span>/gm, '')
          comment = comment.replace(/<li data-list="bullet">/gm, '<li>&nbsp;&nbsp;&nbsp; • ')
          for (let i = 1; i < 10; i++) {
            const newCheck = new RegExp(`<li([^>]*)ql-indent-${i}([^>]*)>`, 'gm')
            const nbspList = '&nbsp;'.repeat(i * 3)
            comment = comment.replace(newCheck, `<li style="margin-left:${i * 30}px">${nbspList} • `)
          }
        }
        commentDom.innerHTML = comment

        htmlContainer.appendChild(logo)
        htmlContainer.appendChild(title)
        htmlContainer.appendChild(pCom)
        htmlContainer.appendChild(commentDom)
        mainHtmlContainer.appendChild(htmlContainer)
        document.body.appendChild(mainHtmlContainer)

        const { width: w, height: h } = mainHtmlContainer.getBoundingClientRect()
        doc = new jsPDF(w > h ? 'l' : 'p', 'px', [w, h + 50], true)
        await addHTML(doc, htmlContainer)
        mainHtmlContainer.remove()

        doc.addPage([width / 2, height / 2], width > height ? 'l' : 'p')
      } else {
        doc = new jsPDF(width > height ? 'l' : 'p', 'px', [width / 2, height / 2], true)
      }

      doc.addImage(canvas.toDataURL('image/jpeg', 1), 'JPEG', 0, 0, width / 2, height / 2, '', 'FAST')
      doc.save(filename)
    } finally {
      if (!noPopup) {
        this.appService.alert.next(null)
      }

      this.duringPrint = false
      document.body.classList.remove('remove-height')
      document.body.classList.remove('on-print')

      if (resolveExport) {
        resolveExport(true)
      }
    }
  }

  toggleSidebar() {
    this.appService.toggleMenu()
  }

  onSidebarEnter(event: PointerEvent) {
    if (event.pointerType === 'touch' || this.appService.isMenuOpen() || this.activeSidebarMenu) return
    clearTimeout(this.peekTimer)
    this.peekTimer = setTimeout(() => this.isPeeking.set(true), 300)
  }

  onSidebarLeave(event: PointerEvent) {
    clearTimeout(this.peekTimer)
    const surface = event.currentTarget as HTMLElement
    if (!this.activeSidebarMenu && !surface.querySelector(':focus-visible')) this.dismissPeek()
  }

  onSidebarFocus(event: FocusEvent) {
    const target = event.target as HTMLElement
    if (this.appService.isMenuOpen() || this.restoringSidebarFocus || !target.matches(':focus-visible')) return
    if (!this.isPeeking()) this.peekFocusOrigin = target
    this.isPeeking.set(true)
  }

  onSidebarBlur(event: FocusEvent) {
    if (!this.activeSidebarMenu && !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
      this.dismissPeek()
    }
  }

  onSidebarEscape(event: Event) {
    const target = event.target
    if (!this.isPeeking() || this.activeSidebarMenu || !(target instanceof Element) || target.closest('.mat-mdc-menu-panel')) return
    const focusOrigin = this.peekFocusOrigin ?? (target.closest('#sidebar-tools-list') ? this.toolsButton?.nativeElement : undefined)
    this.dismissPeek()
    if (focusOrigin) this.restoreSidebarFocus(focusOrigin)
  }

  onSidebarMenuOpened(trigger: MatMenuTrigger) {
    clearTimeout(this.peekTimer)
    this.activeSidebarMenu = trigger
  }

  onSidebarMenuClosed(button: HTMLButtonElement) {
    this.activeSidebarMenu = undefined
    this.dismissPeek()
    this.restoreSidebarFocus(button)
  }

  private restoreSidebarFocus(button: HTMLElement) {
    this.restoringSidebarFocus = true
    button.focus({ preventScroll: true })
    this.restoringSidebarFocus = false
  }

  onSidebarTransitionEnd(event: TransitionEvent) {
    if (event.target === event.currentTarget && event.propertyName === 'width') this.activeSidebarMenu?.updatePosition()
  }

  private dismissPeek() {
    clearTimeout(this.peekTimer)
    this.peekFocusOrigin = undefined
    this.isPeeking.set(false)
  }

  /**
   * onActionComment
   */
  onActionComment(action: ActionsInterface, htmlComment?: string) {
    switch (action.id) {
      case 'export':
        this.askExportAsPdf()
        break
      case 'export-with-comment':
        this.askExportAsPdf(htmlComment)
        break
      default:
        if (this.exportAsPdfPromiseResolve) {
          this.exportAsPdfPromiseResolve(true)
        }
        break
    }

    this.promptComment = false
  }

  /**
   * Click de demande d'ouverture ou de fermeture de paneau d'aide
   */
  onTogglePanelHelper() {
    this.panelHelper = !this.panelHelper
    if (this.documentation && this.panelHelper) {
      this.kPIService.register(REQUET_HELP_PAGE, this.documentation.path)
      this.onForcePanelHelperToShow(this.documentation)
    }
  }

  /**
   * Methode à disposition pour forcer l'ouverture du paneau, pratique pour un appel exterieur du composant
   * @param documentation
   */
  onForcePanelHelperToShow(documentation: DocumentationInterface | null, opened: boolean = true) {
    if (documentation) this.documentationToShow = documentation
    this.panelHelper = opened
  }

  /**
   * Demande de téléchargement du calculateur
   */
  onDownloadCalculator() {
    this.appService.alert.next({
      text: "Le téléchargement va démarrer : cette opération peut, selon votre ordinateur, prendre plusieurs secondes. Merci de patienter jusqu'à l'ouverture de votre fenêtre de téléchargement.",
    })
  }

  onSelect(path: string) {
    this.dismissPeek()
    this.pageSelected.emit(path)
  }

  documentUrl(id: 'guide-utilisateur' | 'nomenclature' | 'data-book') {
    const isCa = this.userService.isCa()
    if (id === 'guide-utilisateur') return isCa ? DOCUMENTATION_URL_CA : DOCUMENTATION_URL
    if (id === 'data-book') return isCa ? DATA_GITBOOK_CA : DATA_GITBOOK
    if (isCa) return NOMENCLATURE_DOWNLOAD_URL_CA
    return this.referentielService.isDroitLocal() ? NOMENCLATURE_DROIT_LOCAL_DOWNLOAD_URL : NOMENCLATURE_DOWNLOAD_URL
  }

  logTool(id: string, url: string) {
    this.kPIService.register(REQUEST_USER_MANUAL, id)
    this.serverService.post('centre-d-aide/log-documentation-link', { value: url })
  }

  downloadAgentTemplate() {
    this.excelService.generateAgentFile()
    this.logTool('fiche-agent', this.userService.isCa() ? IMPORT_ETP_TEMPLATE_CA : IMPORT_ETP_TEMPLATE)
  }

  /**
   * Changement de la date via le selecteur
   * @param date
   */
  changeMonth(date: Date) {
    this.activitiesService.activityMonth.set(date)
  }

  ngAfterViewInit() {
    setTimeout(() => this.refreshHeight())
  }

  /**
   * Resize le wrapper lorsqu'une bannière apparaît ou disparaît
   */
  refreshHeight() {
    setTimeout(() => {
      const newsHeight = this.news?.offsetHeight || 0
      const feedbackHeight = this.feedbackBanner?.offsetHeight || 0
      this.topPadding = newsHeight + feedbackHeight
    })
  }

  onFeedbackSubmitted() {
    this.showFeedbackPopup = false
    this.feedbackBanner?.hideAfterSubmit()
    this.refreshHeight()
  }

  private isE2ETest() {
    return typeof window !== 'undefined' && Boolean((window as any).Cypress)
  }

  async tryAutoShowFeedbackPopup() {
    if (this.isE2ETest() || this.showFeedbackPopup || this.feedbackService.isAutoPopupShown()) {
      return
    }

    const status = await this.feedbackService.getStatus()

    if (status.hasResponded || !status.eligibleForFeedback) {
      return
    }

    this.feedbackService.markAutoPopupShown()
    this.showFeedbackPopup = true
  }

  /**
   * Save scroll position
   * @param event
   */
  onScroll(event: any) {
    this.appService.scrollPosition.set(event.target.scrollTop)
  }
}
