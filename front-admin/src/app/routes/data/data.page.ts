import { Component } from '@angular/core';
import { orderBy } from 'lodash';
import * as FileSaver from 'file-saver';
import * as xlsx from 'xlsx';
import { JuridictionInterface } from '../../interfaces/juridiction';
import { ExtractsDataService } from '../../services/extracts-data/extracts-data.service';
import { HumanResourceService } from '../../services/human-resource/human-resource.service';
import { ReferentielService } from '../../services/referentiel/referentiel.service';
import { getShortMonthString } from '../../utils/dates';
import { CommonModule } from '@angular/common';
import { WrapperComponent } from '../../components/wrapper/wrapper.component';
import { ImportAllActivitiesComponent } from './import-all-activities/import-all-activities.component';
import {
  SectionNavComponent,
  SectionNavItem,
} from '../../components/section-nav/section-nav.component';
import { AutocompleteOption } from '../../components/autocomplete/autocomplete.component';
import { ImportActivitiesListComponent } from './import-activities-list/import-activities-list.component';
import {
  PeriodExtractFormComponent,
  PeriodExtractMessage,
  PeriodExtractValue,
} from './period-extract-form/period-extract-form.component';

/**
 * Excel file details
 */
const EXCEL_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8';
/**
 * Excel file extension
 */
const EXCEL_EXTENSION = '.xlsx';

/**
 * Message quand la période choisie ne contient aucune donnée
 */
const NO_DATA_MESSAGE =
  'Aucune donnée pour cette juridiction sur la période sélectionée';

/**
 * Date du 1er du mois à minuit UTC, comme le renvoyait new Date('AAAA-MM')
 * avec l'ancien champ <input type="month">
 */
function monthInputDate(date: Date) {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth()));
}

/**
 * Excel file headers for extract
 */
const extractHeaders = [
  ' ',
  'Période',
  'Entrées logiciel',
  'Entrées A-JUSTées',
  'Sorties logiciel',
  'Sorties A-JUSTées',
  'Stock logiciel',
  'Stock A-JUSTé',
];

/**
 * Excel file headers for compare
 */
const compareHeaders = [
  ' ',
  'Période',

  'Entrées',
  'A-JUSTÈ - Entrées',
  'Pharos - Entrées',
  'TJ - Entrées',
  'Écart A-JUST / Pharos - Entrées',
  'Écart A-JUST / TJ - Entrées',

  'A-JUST - Sorties',
  'A-JUSTÉ - Sorties',
  'Pharos - Sorties',
  'TJ - Sorties',
  'Écart A-JUST / Pharos - Sorties',
  'Écart A-JUST / TJ - Sorties',

  'A-JUST - Stocks',
  'A-JUSTÉ - Stocks',
  'Pharos - Stocks',
  'TJ - Stocks',
  'Écart A-JUST / Pharos - Stocks',
  'Écart A-JUST / TJ - Stocks',
];

/**
 * Excel file headers sum for extract
 */
const extractHeadersSum = [
  ' ',
  'Période',
  'Total entrées logiciel',
  'Total entrées après A-JUSTements',
  '% A-JUSTement Entrées',
  'Total sorties logiciel',
  'Total sorties après A-JUSTements',
  '% A-JUSTement Sorties',
  'Stock logiciel',
  'Stock après A-JUSTements',
  '% A-JUSTement Stock',
];

/**
 * Excel file headers sum for compare
 */
const compareHeadersSum = [
  ' ',
  'Période',

  'Total A-JUST - Entrées',
  'Total Pharos - Entrées',
  'Total TJ - Entrées',
  'Écart A-JUST / Pharos - Entrées',
  'Écart A-JUST / TJ - Entrées',

  'Total A-JUST - Sorties',
  'Total Pharos - Sorties',
  'Total TJ - Sorties',
  'Écart A-JUST / Pharos - Sorties',
  'Écart A-JUST / TJ - Sorties',

  'Total A-JUST - Stocks',
  'Total Pharos - Stocks',
  'Total TJ - Stocks',
  'Écart A-JUST / Pharos - Stocks',
  'Écart A-JUST / TJ - Stocks',
];

@Component({
  standalone: true,
  imports: [
    CommonModule,
    WrapperComponent,
    ImportAllActivitiesComponent,
    SectionNavComponent,
    ImportActivitiesListComponent,
    PeriodExtractFormComponent,
  ],
  templateUrl: './data.page.html',
  styleUrls: ['./data.page.scss'],
})
export class DataPage {
  /** Sections of the page, shown one at a time through the section nav */
  readonly sections: readonly SectionNavItem[] = [
    { id: 'all-activities', label: 'Toutes les activités' },
    { id: 'activities-list', label: "Liste d'activités" },
    { id: 'data-extractor', label: 'Extracteur de données' },
    { id: 'comparatif', label: 'Comparatif A-just / Pharos / TJ' },
  ];
  currentSection: string = this.sections[0].id;
  juridictionList: JuridictionInterface[] = [];
  /** Juridictions proposées dans les champs d'autocomplétion */
  juridictionOptions: AutocompleteOption[] = [];
  extractLoading = false;
  extractMessage: PeriodExtractMessage | null = null;
  compareLoading = false;
  compareMessage: PeriodExtractMessage | null = null;
  juridictionName: string = '';
  extractBackupId: number | null = null;
  extractDateStart: Date | null = null;
  extractDateStop: Date | null = null;
  comapreBackupId: number | null = null;
  compareDateStart: Date | null = null;
  compareDateStop: Date | null = null;
  data: any = undefined;
  sumTab: any = undefined;

  constructor(
    private extractDataService: ExtractsDataService,
    private humanResourceService: HumanResourceService,
    private referentielService: ReferentielService,
  ) {}

  ngOnInit() {
    this.onLoad();
  }

  onLoad() {
    this.humanResourceService.getBackupList().then((datas: any) => {
      datas.map((elem: JuridictionInterface) =>
        this.juridictionList.push(elem),
      );
      this.juridictionOptions = this.juridictionList.map((j) => ({
        id: j.id,
        label: j.label,
      }));
    });
    this.extractDataService.getJuridictionAjusted({
      dateStart: new Date(2023, 5),
      dateStop: new Date(),
    });
    this.referentielService.getReferentiels();
  }

  /**
   * Trier data par code import
   */
  sortByCodeImport(sumTab: any) {
    sumTab = orderBy(sumTab, ['codeUnit', 'codeCent'], ['asc']);
    sumTab.forEach(function (v: any) {
      delete v['codeUnit'];
      delete v['codeCent'];
      delete v['idReferentiel'];
    });
    return sumTab;
  }

  /**
   * Retourne la largeur de chaque colonne en nombre de charactère
   * @param headers
   * @param element
   * @returns
   */
  getColumnWidth(headers: any, element: any) {
    //console.log('Headers:', headers)
    return headers.map((header: any) => {
      return {
        wch: Math.max(
          header.length,
          element.reduce(
            (w: any, r: any) =>
              Math.max(w || 10, (r[header] || []).length || 10),
            10,
          ),
        ),
      };
    });
  }

  /**
   * Génère le nom du ficher téléchargé
   * @returns
   */
  getExportFileName(type: string, dateStart: Date, dateStop: Date) {
    return `${type}_${this.getTotalPeriodeLabel(
      dateStart || new Date(),
      dateStop || new Date(),
    )}_${this.juridictionName}`;
  }

  /**
   * Génère un onglet excel
   * @param headers
   * @param data
   * @returns
   */
  generateWorkSheet(headers: any, data: any) {
    const worksheet = xlsx.utils.json_to_sheet(data, {});
    worksheet['!cols'] = this.getColumnWidth(headers, data);
    //console.log("WorkSheet['!cols]:", worksheet['!cols'])
    //console.log("WorkSheet:", worksheet)

    return worksheet;
  }

  /**
   * Retourne le nom d'un onglet excel formaté
   */
  getMonthTabName(act: any) {
    return (
      getShortMonthString(new Date(act.periode)) +
      ' ' +
      new Date(act.periode).getFullYear()
    );
  }

  /**
   * Retourne le label de la période à extraire
   * @param extractDateStart
   * @param extractDateStop
   * @returns
   */
  getTotalPeriodeLabel(dateStart: Date, dateStop: Date) {
    return (
      'De ' +
      (getShortMonthString(new Date(dateStart)) +
        ' ' +
        new Date(dateStart).getFullYear()) +
      ' à ' +
      (getShortMonthString(new Date(dateStop)) +
        ' ' +
        new Date(dateStop).getFullYear())
    );
  }

  /**
   * Génère la donnée formatée à injecter dans le fichier Excel d'extractionsssss
   * @param act
   * @param monthTabName
   * @returns
   */
  generateFormatedDataMonthForExtract(
    act: any,
    monthTabName: string,
    total = false,
  ) {
    const sortCodeArray = act.contentieux.code_import
      .split('.')
      .filter((y: String) => y !== '')
      .map((x: string) => (x === '0' ? 0.1 : Number(x)));

    const ref =
      this.humanResourceService.contentieuxReferentielOnly.value
        .map((x) => x.id)
        .includes(act.idReferentiel) === true
        ? true
        : false;
    const obj = {
      [' ']:
        ref === true ? 'Total ' + act.contentieux.label : act.contentieux.label,
      ['codeUnit']: sortCodeArray[0] || 0,
      ['codeCent']: sortCodeArray[1] * 10 || -1,
      Période: monthTabName,
      [total === true ? 'Total entrées logiciel' : 'Entrées logiciel']:
        act.originalEntrees,
      [total === true
        ? 'Total entrées après A-JUSTements'
        : 'Entrées A-JUSTées']: act.entrees,
      ['% A-JUSTement Entrées']:
        act.entrees && act.originalEntrees && act.originalEntrees
          ? Math.abs(
              (act.entrees - act.originalEntrees) / act.originalEntrees,
            ).toFixed(2)
          : null,
      [total === true ? 'Total sorties logiciel' : 'Sorties logiciel']:
        act.originalSorties,
      [total === true
        ? 'Total sorties après A-JUSTements'
        : 'Sorties A-JUSTées']: act.sorties,
      ['% A-JUSTement Sorties']:
        act.sorties && act.originalSorties && act.originalSorties
          ? Math.abs(
              (act.sorties - act.originalSorties) / act.originalSorties,
            ).toFixed(2)
          : null,
      ['Stock logiciel']: act.originalStock,
      ['Stock après A-JUSTements']: act.stock,
      ['% A-JUSTement Stocks']:
        act.stock && act.originalStock && act.originalStock
          ? Math.abs(
              (act.stock - act.originalStock) / act.originalStock,
            ).toFixed(2)
          : null,
      ['Observations']: '',
    };
    return obj;
  }

  /**
   * Génère la donnée formatée à injecter dans le fichier Excel de comparaison
   * @param act
   * @param monthTabName
   * @returns
   */
  generateFormatedDataMonthForCompare(
    act: any,
    monthTabName: string,
    total = false,
  ) {
    const sortCodeArray = act.contentieux.code_import
      .split('.')
      .filter((y: String) => y !== '')
      .map((x: string) => (x === '0' ? 0.1 : Number(x)));

    const ref =
      this.humanResourceService.contentieuxReferentielOnly.value
        .map((x) => x.id)
        .includes(act.idReferentiel) === true
        ? true
        : false;
    const obj = {
      [' ']:
        ref === true ? 'Total ' + act.contentieux.label : act.contentieux.label,
      ['codeUnit']: sortCodeArray[0] || 0,
      ['codeCent']: sortCodeArray[1] * 10 || -1,
      Période: monthTabName,
      [total === true ? 'Total A-JUST - Entrées' : 'A-JUST - Entrées']:
        act.originalEntrees,
      [total === true ? 'Total A-JUSTÉ - Entrées' : 'A-JUSTÉ - Entrées']:
        act.entrees,
      [total === true ? 'Total Pharos - Entrées' : 'Pharos - Entrées']: '',
      [total === true ? 'Total TJ - Entrées' : 'TJ - Entrées']: '',
      ['Ecart A-JUST / Pharos - Entrées']: '',
      ['Ecart A-JUST / TJ - Entrées']: '',

      [total === true ? 'Total A-JUST - Sorties' : 'A-JUST - Sorties']:
        act.originalSorties,
      [total === true ? 'Total A-JUSTÉ - Sorties' : 'A-JUSTÉ - Sorties']:
        act.sorties,
      [total === true ? 'Total Pharos - Sorties' : 'Pharos - Sorties']: '',
      [total === true ? 'Total TJ - Sorties' : 'TJ - Sorties']: '',
      ['Ecart A-JUST / Pharos - Sorties']: '',
      ['Ecart A-JUST / TJ - Sorties']: '',

      [total === true ? 'Total A-JUST - Stocks' : 'A-JUST - Stocks']:
        act.originalStock,
      [total === true ? 'Total A-JUSTÉ - Stocks' : 'A-JUSTÉ - Stocks']:
        act.stock,
      [total === true ? 'Total Pharos - Stocks' : 'Pharos - Stocks']: '',
      [total === true ? 'Total TJ - Stocks' : 'TJ - Stocks']: '',
      ['Ecart A-JUST / Pharos - Stocks']: '',
      ['Ecart A-JUST / TJ - Stocks']: '',
      ['Observations']: '',
    };
    return obj;
  }

  onExtractData(value: PeriodExtractValue) {
    this.extractMessage = null;
    this.extractLoading = true;

    this.extractBackupId = value.backupId;
    this.extractDateStart = monthInputDate(value.monthStart);
    this.extractDateStop = monthInputDate(value.monthStop);

    this.extractDateStop.setMonth(this.extractDateStop.getMonth() + 1);

    const juridiction = this.juridictionList.filter(
      (elem) => elem.id === this.extractBackupId,
    );
    this.juridictionName = juridiction[0].label;

    return this.extractDataService
      .extractdata({
        backupId: this.extractBackupId,
        dateStart: this.extractDateStart,
        dateStop: this.extractDateStop,
      })
      .then((data) => {
        this.data = data.data.list;
        this.sumTab = data.data.sumTab;

        if (this.sumTab.length) {
          let monthTabName = '';
          const workbook = xlsx.utils.book_new();

          this.sumTab = this.sumTab
            .map((act: any) => {
              return this.generateFormatedDataMonthForExtract(
                act,
                this.getTotalPeriodeLabel(
                  this.extractDateStart || new Date(),
                  this.extractDateStop || new Date(),
                ),
                true,
              );
            })
            .filter(
              (r: any) =>
                this.referentielService.idsIndispo.indexOf(r.idReferentiel) ===
                  -1 &&
                this.referentielService.idsSoutien.indexOf(r.idReferentiel) ===
                  -1,
            );

          this.sumTab = this.sortByCodeImport(this.sumTab);
          xlsx.utils.book_append_sheet(
            workbook,
            this.generateWorkSheet(extractHeadersSum, this.sumTab),
            'Total sur la période',
          );

          this.data = Object.keys(this.data).map((key: any) => {
            this.data[key] = this.data[key]
              .map((act: any) => {
                monthTabName = this.getMonthTabName(act);
                return this.generateFormatedDataMonthForExtract(
                  act,
                  monthTabName,
                );
              })
              .filter(
                (r: any) =>
                  this.referentielService.idsIndispo.indexOf(
                    r.idReferentiel,
                  ) === -1 &&
                  this.referentielService.idsSoutien.indexOf(
                    r.idReferentiel,
                  ) === -1,
              );

            this.data[key] = this.sortByCodeImport(this.data[key]);
            xlsx.utils.book_append_sheet(
              workbook,
              this.generateWorkSheet(extractHeaders, this.data[key]),
              monthTabName,
            );
          });

          const excelBuffer: any = xlsx.write(workbook, {
            bookType: 'xlsx',
            type: 'array',
          });

          const dataSaved: Blob = new Blob([excelBuffer], { type: EXCEL_TYPE });
          FileSaver.saveAs(
            dataSaved,
            this.getExportFileName(
              'Extraction_Données_D_Activité',
              this.extractDateStart || new Date(),
              this.extractDateStop || new Date(),
            ) + EXCEL_EXTENSION,
          );
        } else {
          this.extractMessage = { type: 'info', text: NO_DATA_MESSAGE };
        }
      })
      .catch(() => {
        this.extractMessage = {
          type: 'error',
          text: 'La génération du fichier a échoué.',
        };
      })
      .finally(() => {
        this.extractLoading = false;
      });
  }

  onCompareData(value: PeriodExtractValue) {
    this.compareMessage = null;
    this.compareLoading = true;

    const tmpDateStop = monthInputDate(value.monthStop);

    this.comapreBackupId = value.backupId;
    this.compareDateStart = monthInputDate(value.monthStart);
    this.compareDateStop = new Date(
      tmpDateStop.getFullYear(),
      tmpDateStop.getMonth() + 1,
      0,
    );
    //console.log('compareDateStop:', this.compareDateStop)

    const juridiction = this.juridictionList.filter(
      (elem) => elem.id === this.comapreBackupId,
    );
    this.juridictionName = juridiction[0].label;

    return this.extractDataService
      .extractdata({
        backupId: this.comapreBackupId,
        dateStart: this.compareDateStart,
        dateStop: this.compareDateStop,
      })
      .then((data) => {
        this.data = data.data.list;
        this.sumTab = data.data.sumTab;

        if (this.sumTab.length) {
          let monthTabName = '';
          const workbook = xlsx.utils.book_new();

          this.sumTab = this.sumTab
            .map((act: any) => {
              return this.generateFormatedDataMonthForCompare(
                act,
                this.getTotalPeriodeLabel(
                  this.compareDateStart || new Date(),
                  this.compareDateStop || new Date(),
                ),
                true,
              );
            })
            .filter(
              (r: any) =>
                this.referentielService.idsIndispo.indexOf(r.idReferentiel) ===
                  -1 &&
                this.referentielService.idsSoutien.indexOf(r.idReferentiel) ===
                  -1,
            );

          this.sumTab = this.sortByCodeImport(this.sumTab);
          xlsx.utils.book_append_sheet(
            workbook,
            this.generateWorkSheet(compareHeadersSum, this.sumTab),
            'Total sur la période',
          );

          this.data = Object.keys(this.data).map((key: any) => {
            this.data[key] = this.data[key]
              .map((act: any) => {
                monthTabName = this.getMonthTabName(act);
                return this.generateFormatedDataMonthForCompare(
                  act,
                  monthTabName,
                );
              })
              .filter(
                (r: any) =>
                  this.referentielService.idsIndispo.indexOf(
                    r.idReferentiel,
                  ) === -1 &&
                  this.referentielService.idsSoutien.indexOf(
                    r.idReferentiel,
                  ) === -1,
              );

            this.data[key] = this.sortByCodeImport(this.data[key]);
            xlsx.utils.book_append_sheet(
              workbook,
              this.generateWorkSheet(compareHeaders, this.data[key]),
              monthTabName,
            );
          });

          const excelBuffer: any = xlsx.write(workbook, {
            bookType: 'xlsx',
            type: 'array',
          });

          const dataSaved: Blob = new Blob([excelBuffer], { type: EXCEL_TYPE });
          FileSaver.saveAs(
            dataSaved,
            this.getExportFileName(
              'Comparatif_A-JUST_Pharos',
              this.compareDateStart || new Date(),
              this.compareDateStop || new Date(),
            ) + EXCEL_EXTENSION,
          );
        } else {
          this.compareMessage = { type: 'info', text: NO_DATA_MESSAGE };
        }
      })
      .catch(() => {
        this.compareMessage = {
          type: 'error',
          text: 'La génération du fichier a échoué.',
        };
      })
      .finally(() => {
        this.compareLoading = false;
      });
  }
}
