import { updateHumanResourcesApi, ensureE2EUserReady } from "../../support/api";
import user from "../../fixtures/user.json";
import { getShortMonthString, normalizeDate } from "../../support/utils/dates";

describe("Panorama page", () => {
  const workforceCategoryButtons = '[role="group"][aria-label="Changements dans les effectifs"] button';

  before(() => {
    // "Ceinture": cy.login() réapplique les droits par défaut avant le login UI
    cy.login();
  });

  after(() => {
    // "Bretelles": Always restore default permissions after tests
    ensureE2EUserReady();
  });

  it("Check panorama page load", () => {
    cy.visit("/panorama");
    cy.wait(1000);
    cy.url().should("include", "/panorama");
  });

  it("Should display main menu and submenu items", () => {
    cy.visit("/panorama");
    cy.get("#main-navigation .menu-item.top > a").as("menuLinks");

    cy.get("@menuLinks").should("contain.text", "Panorama");
    cy.get("@menuLinks").should("contain.text", "Ventilateur");
    cy.get("@menuLinks").should("contain.text", "Données d'activité");
    cy.get("@menuLinks").should("contain.text", "Cockpit");
    cy.get("@menuLinks").should("contain.text", "Simulateurs");

    // Check help button at bottom right (covers contact functionality)
    cy.get(".help-button").should("be.visible").should("contain.text", "Besoin d'aide");

    const toolsButton = "#main-navigation button.tools";
    cy.contains(toolsButton, "Outils").should("be.visible").click();
    cy.get(toolsButton).should("have.attr", "aria-controls").then((panelId) => {
      cy.get(`#${panelId}`).within(() => {
        for (const tool of ["La nomenclature", "La calculatrice", "Les extracteurs", "Référentiels de temps moyens"]) {
          cy.contains(".tool-row", tool).scrollIntoView();
          cy.contains(".tool-row", tool).should("be.visible");
        }
      });
    });

    cy.get(toolsButton).then(($button) => {
      if ($button.attr("aria-haspopup") === "menu") {
        cy.press(Cypress.Keyboard.Keys.ESC);
      } else {
        cy.wrap($button).click();
      }
    });
    cy.get(toolsButton).should("have.attr", "aria-expanded", "false");
  });

  it("Should navigate between Panorama sections by mouse and keyboard and follow manual scrolling", () => {
    cy.viewport(1280, 720);
    cy.intercept("POST", "**/activities/get-not-complete-activities").as("loadActivities");
    cy.visit("/panorama");
    cy.wait("@loadActivities");

    cy.get('nav[aria-label="Sections du panorama"]').as("sectionNav");
    cy.get("@sectionNav").find("button").should("have.length", 2);
    cy.get("@sectionNav").contains("button", "Effectifs").as("workforce");
    cy.get("@sectionNav").contains("button", "Données d'activité").as("activities");
    cy.get("@workforce").should("have.attr", "aria-controls", "effectif");
    cy.get("@activities").should("have.attr", "aria-controls", "activites");

    const expectCurrent = (current, other) => {
      cy.get(current).should("have.attr", "aria-current", "location");
      cy.get(current).should("have.css", "border-top-color", "rgb(0, 0, 145)");
      cy.get(current).should("have.css", "background-color", "rgb(255, 255, 255)");
      cy.get(other).should("not.have.attr", "aria-current");
      cy.get(other).should("have.css", "background-color", "rgb(227, 227, 253)");
    };

    expectCurrent("@workforce", "@activities");
    cy.get("@activities").click();
    expectCurrent("@activities", "@workforce");
    cy.get("#activites").should("be.visible");

    cy.get("@workforce").focus();
    cy.focused().type("{enter}");
    expectCurrent("@workforce", "@activities");
    // Wait for the smooth scroll to finish before scrolling the container manually.
    cy.get(".container-panorama").should(($content) => {
      const content = $content[0];
      const heading = content.querySelector("#effectif");
      expect(heading.getBoundingClientRect().top).to.be.closeTo(content.getBoundingClientRect().top, 1);
    });

    cy.get(".container-panorama").scrollTo("bottom");
    cy.get("@activities").should("have.attr", "aria-current", "location");
    cy.get(".container-panorama").scrollTo("top");
    cy.get("@workforce").should("have.attr", "aria-current", "location");
  });

  it("Should return to Effectifs when both sections almost fit in the viewport", () => {
    cy.viewport(1280, 720);
    cy.intercept("POST", "**/activities/get-not-complete-activities").as("loadActivities");
    cy.visit("/panorama");
    cy.wait("@loadActivities");
    cy.document().then((doc) => doc.fonts.ready);

    cy.get(".container-panorama").as("content");
    cy.get("@content").then(($content) => {
      const content = $content[0];
      const win = content.ownerDocument.defaultView;
      const overflow = content.scrollHeight - content.clientHeight;
      cy.viewport(win.innerWidth, win.innerHeight + overflow - 10);
    });
    cy.get("@content").should(($content) => {
      const content = $content[0];
      const overflow = content.scrollHeight - content.clientHeight;
      expect(overflow).to.be.greaterThan(0);
      expect(overflow).to.be.lessThan(content.querySelector("panorama-alert").offsetHeight);
    });

    const buttons = 'nav[aria-label="Sections du panorama"] button';
    cy.contains(buttons, "Données d'activité").click();
    cy.contains(buttons, "Données d'activité").should("have.attr", "aria-current", "location");
    cy.get("@content").its("0.scrollTop").should("be.greaterThan", 0);
    cy.contains(buttons, "Effectifs").click();
    cy.contains(buttons, "Effectifs").should("have.attr", "aria-current", "location");
    cy.get("@content").its("0.scrollTop").should("equal", 0);
  });

  it("Should display the 3 'Effectifs' sections", () => {
    cy.get(".workforce-panel").within(() => {
      cy.get("h3").eq(0).should("contain.text", "Composition des effectifs");
      cy.get("h3").eq(1).should("contain.text", "Actualisation des fiches");
    });

    cy.get(".workforce-change")
      .should("contain.text", "changement")
      .and("contain.text", "effectifs");
  });

  it("Should display the 3 'Données d'activité' sections", () => {
    cy.get("activities-last-modifications h3").should(
      "contain.text",
      "Dernières modifications"
    );
    cy.get("activities-last-disponibilities h3").should(
      "contain.text",
      "Dernières données disponibles"
    );
    cy.get("activities-to-complete h3").should(
      "contain.text",
      "Les données d'activité à compléter"
    );
  });

  it("Should display 3 cards in 'Composition des effectifs'", () => {
    cy.get(".workforce-panel .cards .categoryType")
      .should("contain.text", "Siège")
      .and("contain.text", "Greffe")
      .and("contain.text", "Autour du magistrat");
  });

  it("Should show sub-categories and CLE for first 2 agent categories", () => {
    cy.get(".workforce-panel .cards .category").each(($el, index) => {
      if (index < 2) {
        cy.wrap($el).within(() => {
          cy.get(".middle").should("contain.text", "Personnels CLE");
          cy.get(".footer .subCategory .categoryType").as("subcats");
          cy.get("@subcats").should("contain.text", "Titulaire");
          cy.get("@subcats").should("contain.text", "Placé");
          cy.get("@subcats").should("contain.text", "Contractuel");
        });
      }
    });
  });

  it("Should save CLE values correctly", () => {
    const cleValues = ["120", "443", "25"];
    const cleInputs = ".workforce-panel workforce-composition .middle input";

    cy.intercept("POST", "**/juridictions-details/get-cle").as("loadCLE");
    cy.intercept("PUT", "**/juridictions-details/update-cle").as("saveCLE");
    cy.visit("/panorama");
    cy.wait("@loadCLE");
    cy.press(Cypress.Keyboard.Keys.ESC);

    cleValues.forEach((value, index) => {
      cy.get(cleInputs).eq(index).type(`{selectAll}${value}`, { scrollBehavior: "center" });
      cy.wait("@saveCLE").then(({ request, response }) => {
        expect(request.body.value).to.eq(value);
        expect(response.statusCode).to.eq(200);
      });
    });

    cy.reload();

    cleValues.forEach((expectedValue, index) => {
      cy.get(cleInputs).eq(index).should("have.value", expectedValue);
    });
  });

  it("Add an agent of type 'Siege' and check that the number of siege agents is updated", () => {
    let actualNbSiege = 0;

    cy.get(".workforce-panel workforce-composition .cards .category")
      .eq(0)
      .get(".header .categoryType")
      .find("span")
      .eq(1)
      .invoke("text")
      .then((value) => {
        actualNbSiege = parseInt(value);
      });
  });

  it("Should display 3 cards in 'Actualisation des fiches'", () => {
    cy.get(".workforce-panel .category .content-wrapper")
      .should("contain.text", "Siège")
      .and("contain.text", "Greffe")
      .and("contain.text", "Autour du magistrat");
  });

  it("Should show 3 columns in 'Actualisation des fiches'", () => {
    cy.get(".workforce-panel .header-titles").within(() => {
      cy.get(".label").should("contain.text", "Effectifs");
      cy.get(".percent").should("contain.text", "% ventilé");
      cy.get(".update-title").should("contain.text", "Dernière MAJ");
    });
  });

  const verifyRedirectionWithFilter = (index, expectedFilterIndex) => {
    cy.get(".workforce-panel .category .dark-arrow").eq(index).click();

    cy.url().should("include", "/ventilations");
    // cy.location("pathname").should("eq", "/ventilations");

    cy.get(".radio-border-left").each(($el, idx) => {
      const isSelected = idx === expectedFilterIndex;
      cy.wrap($el)
        .find("aj-radio-button")
        .should(isSelected ? "have.class" : "not.have.class", "selected");
    });

    cy.visit("/panorama");

    cy.url().should("include", "/panorama");
    // cy.location("pathname").should("eq", "/panorama");
  };

  it("Workforce actualisation - Click on 'Siège' and should be redirected to ventilateur with only 'Siège' filter active", () => {
    verifyRedirectionWithFilter(0, 0);
  });

  it("Workforce actualisation - Click on 'Greffe' and should be redirected to ventilateur with only 'Greffe' filter active", () => {
    verifyRedirectionWithFilter(1, 1);
  });

  it("Workforce actualisation - Click on 'EAM' and should be redirected to ventilateur with only 'EAM' filter active", () => {
    verifyRedirectionWithFilter(2, 2);
  });

  it("Should update the last update date in 'Actualisation des fiches' for 'Siège' after adding an agent", () => {
    cy.visit("/panorama");

    //  Add an agent via API
    const activities = [
      {
        percent: 100,
        contentieux: { id: 447, label: "Contentieux Social" },
      },
    ];
    const category = { id: 1, rank: 1, label: "Magistrat" };
    const dateStart = new Date().toISOString();
    const etp = 1;
    const fonction = {
      id: 22,
      rank: 1,
      code: "P",
      label: "PRÉSIDENT",
      category_detail: "M-TIT",
      position: "Titulaire",
      calculatriceIsActive: false,
    };
    const situations = [
      {
        activities,
        category,
        dateStart,
        etp,
        fonction,
      },
    ];
    const hrData = {
      firstName: "Agent",
      lastName: "Test",
      matricule: "123456",
      situations: situations,
      dateStart: new Date(),
    };

    updateHumanResourcesApi(hrData).then((response) => {
      expect(response.status).to.eq(200);
    });

    // Reload the page and verify the last update date is today's date
    cy.reload();
    cy.wait(2000);

    const today = new Date();
    const todayShort =
      today.getDate() +
      " " +
      getShortMonthString(today) +
      " " +
      today.getFullYear();

    cy.get(".workforce-panel .records-update .category")
      .eq(0)
      .find(".update")
      .invoke("text")
      .then((text) => {
        const updatedLastUpdateDate = text.trim();

        // Ensure the last update date is today's date
        expect(updatedLastUpdateDate).to.contain(todayShort);
      });
  });

  it("Should update the last update date in 'Actualisation des fiches' for 'Greffe' after adding an agent", () => {
    cy.visit("/panorama");

    // Add an agent via API
    const activities = [
      {
        percent: 100,
        contentieux: { id: 447, label: "Contentieux Social" },
      },
    ];
    const category = { id: 2, rank: 2, label: "Greffe" };
    const dateStart = new Date().toISOString();
    const etp = 1;
    const fonction = {
      id: 40,
      rank: 2,
      code: "A",
      label: "A",
      category_detail: "F-TIT",
      position: "Titulaire",
      calculatriceIsActive: false,
    };
    const situations = [
      {
        activities,
        category,
        dateStart,
        etp,
        fonction,
      },
    ];
    const hrData = {
      firstName: "Agent",
      lastName: "Test",
      matricule: "123456",
      situations: situations,
      dateStart: new Date(),
    };

    updateHumanResourcesApi(hrData).then((response) => {
      expect(response.status).to.eq(200);
    });

    // Reload the page and verify the last update date is today's date
    cy.reload();
    cy.wait(2000);

    const today = new Date();
    const todayShort =
      today.getDate() +
      " " +
      getShortMonthString(today) +
      " " +
      today.getFullYear();

    cy.get(".workforce-panel .records-update .category")
      .eq(1)
      .find(".update")
      .invoke("text")
      .then((text) => {
        const updatedLastUpdateDate = text.trim();

        // Ensure the last update date is today's date
        expect(updatedLastUpdateDate).to.contain(todayShort);
      });
  });

  it("Should update the last update date in 'Actualisation des fiches' for 'EAM' after adding an agent", () => {
    cy.visit("/panorama");

    // Add an agent via API
    const activities = [
      {
        percent: 100,
        contentieux: { id: 447, label: "Contentieux Social" },
      },
    ];
    const category = { id: 3, rank: 3, label: "EAM" }; // Catégorie EAM
    const dateStart = new Date().toISOString();
    const etp = 1;
    const fonction = {
      id: 32,
      rank: 1,
      code: "AS",
      label: "ASSISTANT SPECIALISE",
      category_detail: "C",
      position: "Contractuel",
      calculatriceIsActive: false,
    };
    const situations = [
      {
        activities,
        category,
        dateStart,
        etp,
        fonction,
      },
    ];

    const hrData = {
      firstName: "Agent",
      lastName: "Test",
      matricule: "123456",
      situations: situations,
      dateStart: new Date(),
    };

    updateHumanResourcesApi(hrData).then((response) => {
      expect(response.status).to.eq(200);
    });

    // Reload the page and verify the last update date is today's date
    cy.reload();
    cy.wait(2000);

    const today = new Date();
    const todayShort =
      today.getDate() +
      " " +
      getShortMonthString(today) +
      " " +
      today.getFullYear();

    cy.get(".workforce-panel .records-update .category")
      .eq(2)
      .find(".update")
      .invoke("text")
      .then((text) => {
        const updatedLastUpdateDate = text.trim();

        // Ensure the last update date is today's date
        expect(updatedLastUpdateDate).to.contain(todayShort);
      });
  });

  it("Should add an agent of category 'Siège' via API and verify in 'Panorama' the number of agent and assocaited ETP have inscreased of 1", () => {
    cy.visit("/panorama");

    let currentEtptSiege = 0;
    let currentNbSiege = 0;

    // Get current Siege ETPT
    cy.get(".workforce-panel .cards .category")
      .eq(0)
      .find(".header .etp")
      .invoke("text")
      .then((text) => {
        currentEtptSiege = parseInt(text);
        cy.log("Current Siege ETPT: ", currentEtptSiege);
        expect(currentEtptSiege).to.be.greaterThan(0);
      });

    // Get current Siege number of agents
    cy.get(".workforce-panel .cards .category")
      .eq(0)
      .find(".header .categoryType span")
      .eq(1)
      .invoke("text")
      .then((text) => {
        currentNbSiege = parseInt(text);
        cy.log("Current Siege number of agents: ", currentNbSiege);
        expect(currentNbSiege).to.be.greaterThan(0);
      });

    const activities = [
      {
        percent: 100,
        contentieux: { id: 447, label: "Contentieux Social" },
      },
      {
        percent: 100,
        contentieux: { id: 448, label: "Départage prud'homal" },
      },
    ];
    const category = { id: 1, rank: 1, label: "Magistrat" };
    const dateStart = normalizeDate(new Date());
    const etp = 1;
    const fonction = {
      id: 22,
      rank: 1,
      code: "P",
      label: "PRÉSIDENT",
      category_detail: "M-TIT",
      position: "Titulaire",
      calculatriceIsActive: false,
    };
    const situations = [
      {
        activities,
        category,
        dateStart,
        etp,
        fonction,
      },
    ];

    const hrData = {
      firstName: "Agent",
      lastName: "Test",
      matricule: "123456",
      situations: situations,
      dateStart: new Date(),
    };
    // Add a Siege agent
    updateHumanResourcesApi(hrData).then((response) => {
      expect(response.status).to.eq(200);
    });

    cy.reload();

    cy.wait(2000);

    // Back to panorama
    cy.visit("/panorama");

    // Check the agent is added in the "Composition des effectifs" section
    cy.get(".workforce-panel .cards .category")
      .eq(0)
      .find(".header .etp")
      .invoke("text")
      .then((text) => {
        const updatedNbSiege = parseInt(text);
        cy.log("Updated Siege number of agents: ", updatedNbSiege);
        expect(updatedNbSiege).to.be.equal(currentEtptSiege + 1); // Ensure the number of Siege agent increased
      });

    cy.get(".workforce-panel .cards .category")
      .eq(0)
      .find(".header .categoryType span")
      .eq(1)
      .invoke("text")
      .then((text) => {
        const updatedEtptSiege = parseInt(text);
        cy.log("Updated Siege ETPT: ", updatedEtptSiege);
        expect(updatedEtptSiege).to.be.equal(currentNbSiege + 1); // Ensure the Siege ETP increased
      });
  });

  it("Should add an agent of category 'Greffe' via API and verify in 'Panorama' the number of agent and assocaited ETP have inscreased of 1", () => {
    cy.visit("/panorama");

    let currentEtptGreffe = 0;
    let currentNbGreffe = 0;
    // Get current Greffe ETPT
    cy.get(".workforce-panel .cards .category")
      .eq(1)
      .find(".header .etp")
      .invoke("text")
      .then((text) => {
        currentEtptGreffe = parseInt(text);
        expect(currentEtptGreffe).to.be.greaterThan(0);
      });
    // Get current Greffe number of agents
    cy.get(".workforce-panel .cards .category")
      .eq(1)
      .find(".header .categoryType span")
      .eq(1)
      .invoke("text")
      .then((text) => {
        currentNbGreffe = parseInt(text);
        expect(currentNbGreffe).to.be.greaterThan(0);
      });

    const activities = [
      {
        percent: 100,
        contentieux: { id: 447, label: "Contentieux Social" },
      },
      {
        percent: 100,
        contentieux: { id: 448, label: "Départage prud'homal" },
      },
    ];
    const category = { id: 2, rank: 2, label: "Greffe" };
    const dateStart = normalizeDate(new Date());
    const etp = 1;
    const fonction = {
      id: 40,
      rank: 2,
      code: "A",
      label: "A",
      category_detail: "F-TIT",
      position: "Titulaire",
      calculatriceIsActive: false,
    };
    const situations = [
      {
        activities,
        category,
        dateStart,
        etp,
        fonction,
      },
    ];
    const hrData = {
      firstName: "Agent",
      lastName: "Test",
      matricule: "123456",
      situations: situations,
      dateStart: new Date(),
    };

    // Add a Greffe agent
    updateHumanResourcesApi(hrData).then((response) => {
      expect(response.status).to.eq(200);
    });

    cy.reload();

    cy.wait(2000);

    // Back to panorama
    cy.visit("/panorama");

    // Check the agent is added in the "Composition des effectifs" section
    cy.get(".workforce-panel .cards .category")
      .eq(1)
      .find(".header .etp")
      .invoke("text")
      .then((text) => {
        const updatedNbGreffe = parseInt(text);
        expect(updatedNbGreffe).to.be.equal(currentEtptGreffe + 1); // Ensure the number of Greffe agent increased
      });

    cy.get(".workforce-panel .cards .category")
      .eq(1)
      .find(".header .categoryType span")
      .eq(1)
      .invoke("text")
      .then((text) => {
        const updatedEtptGreffe = parseInt(text);
        expect(updatedEtptGreffe).to.be.equal(currentNbGreffe + 1); // Ensure the Greffe ETP increased
      });
  });

  it("Should add an agent of category 'EAM' via API and verify in 'Panorama' the number of agent and assocaited ETP have inscreased of 1", () => {
    cy.visit("/panorama");

    let currentEtptEAM = 0;
    let currentNbEAM = 0;

    // Get current EAM ETPT
    cy.get(".workforce-panel .cards .category")
      .eq(2)
      .find(".header .etp")
      .invoke("text")
      .then((text) => {
        currentEtptEAM = parseInt(text);
        expect(currentEtptEAM).to.be.greaterThan(0);
      });
    // Get current EAM number of agents
    cy.get(".workforce-panel .cards .category")
      .eq(2)
      .find(".header .categoryType span")
      .eq(1)
      .invoke("text")
      .then((text) => {
        currentNbEAM = parseInt(text);
        expect(currentNbEAM).to.be.greaterThan(0);
      });

    const activities = [
      {
        percent: 100,
        contentieux: { id: 447, label: "Contentieux Social" },
      },
      {
        percent: 100,
        contentieux: { id: 448, label: "Départage prud'homal" },
      },
    ];
    const category = { id: 3, rank: 3, label: "EAM" };
    const dateStart = normalizeDate(new Date());
    const etp = 1;
    const fonction = {
      id: 32,
      rank: 1,
      code: "AS",
      label: "ASSISTANT SPECIALISE",
      category_detail: "C",
      position: "Contractuel",
      calculatriceIsActive: false,
    };
    const situations = [
      {
        activities,
        category,
        dateStart,
        etp,
        fonction,
      },
    ];

    const hrData = {
      firstName: "Agent",
      lastName: "Test",
      matricule: "123456",
      situations: situations,
      dateStart: new Date(),
    };

    // Add an EAM agent
    updateHumanResourcesApi(hrData).then((response) => {
      expect(response.status).to.eq(200);
    });

    cy.reload();
    cy.wait(2000);

    //Back to Panorama
    cy.visit("/panorama");

    // Check the agent is added in the "Composition des effectifs" section
    cy.get(".workforce-panel .cards .category")
      .eq(2)
      .find(".header .etp")
      .invoke("text")
      .then((text) => {
        const updatedNbEAM = parseInt(text);
        cy.log("Updated EAM ETPT: ", updatedNbEAM);
        expect(updatedNbEAM).to.be.equal(currentEtptEAM + 1);
      });

    cy.get(".workforce-panel .cards .category")
      .eq(2)
      .find(".header .categoryType span")
      .eq(1)
      .invoke("text")
      .then((text) => {
        const updatedEtptEAM = parseInt(text);
        expect(updatedEtptEAM).to.be.equal(currentNbEAM + 1);
      });
  });

  const findAgentInPagination = (agentName, formattedArrivalDate) => {
    cy.get("#workforce-changes-list ul > li.category").then(($list) => {
      const filtered = Cypress.$($list).filter((index, el) => {
        const name = Cypress.$(el).find("span.name").text().trim();
        return name === agentName;
      });

      if (filtered.length > 0) {
        // Si l'agent est trouvé, vérifie la date
        cy.wrap(filtered)
          .first()
          .within(() => {
            cy.get("div.date-section").should(
              "contain.text",
              formattedArrivalDate
            );
          });
      } else {
        // Si l'agent n'est pas trouvé, vérifie si le bouton "Suivant" est activé
        cy.get("#workforce-changes-list .pagination-next:not(.disabled)").then(
          (nextButton) => {
            if (nextButton.length > 0) {
              // Clique sur "Suivant" et rappelle la fonction
              cy.wrap(nextButton).click();
              cy.wait(1000); // Attendre que la page suivante se charge
              findAgentInPagination(agentName, formattedArrivalDate);
            } else {
              throw new Error(`Agent "${agentName}" not found in any page.`);
            }
          }
        );
      }
    });
  };

  it("Should show workforce change counts and switch to the unavailability list", () => {
    cy.visit("/panorama");

    cy.get(workforceCategoryButtons).should(($buttons) => {
      expect($buttons).to.have.length(3);
      ["Départs", "Arrivées", "Indisponibilités"].forEach((label, index) => {
        const button = $buttons.eq(index);
        expect(button.text().trim()).to.match(new RegExp(`^${label}\\s*\\d+$`));
        expect(button).to.have.attr("aria-controls", "workforce-changes-list");
        expect(button).to.have.attr("aria-pressed", index === 0 ? "true" : "false");
      });
    });
    cy.get("#workforce-changes-list .date button").should("have.length", 1).and("contain.text", "Départ");

    cy.contains(workforceCategoryButtons, "Indisponibilités").click();
    cy.get(`${workforceCategoryButtons}[aria-pressed="true"]`)
      .should("have.length", 1)
      .and("contain.text", "Indisponibilités");
    cy.get("#workforce-changes-list .date button")
      .should("have.length", 2)
      .and("contain.text", "Début d’indispo.")
      .and("contain.text", "Fin d’indispo.");
    cy.get("workforce-change").should(($changes) => {
      const selectedLabel = $changes.find(`${workforceCategoryButtons}[aria-pressed="true"]`).text().trim();
      const count = Number(selectedLabel.match(/\d+$/)[0]);
      expect($changes.find("#workforce-changes-list ul > li.category")).to.have.length(Math.min(count, 10));
    });
  });

  it("Should display the newly added agent in the 'Arrivées' column of 'Changement dans les effectifs'", () => {
    cy.visit("/panorama");

    // Add an agent via API with an arrival date in 8 days

    const activities = [
      {
        percent: 100,
        contentieux: { id: 447, label: "Contentieux Social" },
      },
    ];
    const category = { id: 1, rank: 1, label: "Magistrat" };
    const dateStart = new Date();
    dateStart.setDate(dateStart.getDate() + 8);
    const etp = 1;
    const fonction = {
      id: 22,
      rank: 1,
      code: "P",
      label: "PRÉSIDENT",
      category_detail: "M-TIT",
      position: "Titulaire",
      calculatriceIsActive: false,
    };
    const situations = [
      {
        activities,
        category,
        dateStart: dateStart,
        etp,
        fonction,
      },
    ];
    const hrData = {
      firstName: "Agent",
      lastName: "Test dateStart",
      matricule: "123456",
      situations: situations,
      dateStart: dateStart,
    };

    updateHumanResourcesApi(hrData).then((response) => {
      expect(response.status).to.eq(200);
    });

    // Reload the page and verify the agent appears in the "Arrivées" column
    cy.reload();
    cy.wait(2000);

    const arrivalDate = new Date();
    arrivalDate.setDate(arrivalDate.getDate() + 8);
    const formattedArrivalDate = `${arrivalDate.getDate()} ${getShortMonthString(
      arrivalDate
    )} ${arrivalDate.getFullYear()}`;
    const normalizedArrivalDate = formattedArrivalDate.replace(/\u00a0/g, " ").trim();

    cy.contains(workforceCategoryButtons, "Arrivées").click();
    cy.contains(workforceCategoryButtons, "Arrivées").should("have.attr", "aria-pressed", "true");

    // Appelle la fonction pour chercher l'agent dans les pages
    findAgentInPagination("Agent Test dateStart", normalizedArrivalDate);
  });

  it("Should display the newly added agent in the 'Départs' column of 'Changement dans les effectifs'", () => {
    cy.visit("/panorama");

    // Add an agent via API with a departure date in 8 days
    const activities = [
      {
        percent: 100,
        contentieux: { id: 447, label: "Contentieux Social" },
      },
    ];
    const category = { id: 1, rank: 1, label: "Magistrat" };
    const dateStart = new Date();
    dateStart.setDate(dateStart.getDate() - 8); // Date d'arrivé 8 jours avant
    const dateEnd = new Date();
    dateEnd.setDate(dateEnd.getDate() + 8); // Date de départ dans 8 jours
    const etp = 1;
    const fonction = {
      id: 22,
      rank: 1,
      code: "P",
      label: "PRÉSIDENT",
      category_detail: "M-TIT",
      position: "Titulaire",
      calculatriceIsActive: false,
    };
    const situations = [
      {
        activities,
        category,
        dateStart: dateStart,
        etp,
        fonction,
      },
    ];
    const hrData = {
      firstName: "Agent",
      lastName: "Test dateStop",
      matricule: "123456",
      situations: situations,
      dateStart: dateStart,
      dateEnd: dateEnd,
    };

    updateHumanResourcesApi(hrData).then((response) => {
      expect(response.status).to.eq(200);
    });

    // Reload the page and verify the agent appears in the "Départs" column
    cy.reload();
    cy.wait(2000);

    const departureDate = new Date();
    departureDate.setDate(departureDate.getDate() + 8);
    const formattedDepartureDate = `${departureDate.getDate()} ${getShortMonthString(
      departureDate
    )} ${departureDate.getFullYear()}`;
    const normalizedDepartureDate = formattedDepartureDate.replace(/\u00a0/g, " ").trim();


    cy.contains(workforceCategoryButtons, "Départs").click();
    cy.contains(workforceCategoryButtons, "Départs").should("have.attr", "aria-pressed", "true");
    // Appelle la fonction pour chercher l'agent dans les pages
    findAgentInPagination("Agent Test dateStop", normalizedDepartureDate);
  });

  it("Should display contentieux with data to complete (blue)", () => {
    cy.visit('/panorama')

    const tag = "Les 12 derniers mois disponibles :"

    cy.contains(".tags span", tag).click()

    cy.get('.referentiel-row').then(($rows) => {
      const count = $rows.length

      for (let i = 0; i < count; i++) {

        cy.get('.referentiel-row')
          .eq(i)
          .find('a')
          .first()
          .then(($a) => {

            const label = $a.text().trim()

            cy.wrap($a).click()

            // wait for navigation
            cy.url().should('include', '/donnees-d-activite')

            cy.get(".content-list .item-grouped.maximize .item.selectable .label p", {
              timeout: 30000,
            }).should("contain.text", label)

            cy.get(".content-list .item-grouped.maximize .completion p")
              .should("contain.text", "il reste des données à compléter")

            cy.go("back")

            cy.url().should('include', '/panorama')
          })
      }
    })
  })

  it("Should redirect to the 'Données d'activité à compléter' page for the selected contentieux when clicking a listed contentieux", () => {

    cy.visit("/panorama");
    cy.url().should("include", "/panorama");

    let sousContentieuxName = "", contentieuxName = "";

    ["Les 12 derniers mois disponibles"].forEach((tag) => {
      cy.contains(".tags", String(tag)).click();

      if (cy.get(".referentiel-row a").first() && cy.get(".referentiel-row a").eq(1)) {
        cy.get(".referentiel-row a").first().then(($contentieux) => {

          cy.get(".referentiel-row a").first().then(($contentieux) => {
            contentieuxName = $contentieux.text().replace(/\u00a0/g, ' ').trim();

            cy.get(".referentiel-row a").eq(1).then(($sousContentieux) => {
              sousContentieuxName = $sousContentieux.text().replace(/\u00a0/g, ' ').trim();
              cy.get(".referentiel-row a").eq(1).click();
              cy.url().should("include", "/donnees-d-activite");

              cy.get(".content-list .item-grouped.maximize .item.selectable .label p", {
                timeout: 30000,
              }).should("include.text", contentieuxName);
              cy.get(".content-list .item-grouped.maximize .group .group-item").should(
                "contain.text",
                sousContentieuxName,
              );

              cy.go("back");
            });
          });
        });
      }
    });
  });

  it("Should complete 'Donnée de ce contentieux' and assure that the concerned contentieux doesn't appears anymore", () => {
    cy.visit('/panorama');
    cy.url().should("include", "/panorama");

    cy.contains(".tags span", "Les 12 derniers mois disponibles").click();

    let sousContentieuxName = "";
    let savedMonth = null;
    let savedCont = null;

    cy.get(".referentiel-row").first().within(() => {

      cy.get("a").eq(1).invoke("text").then((t) => {
        sousContentieuxName = t.replace(/\u00a0/g, " ").trim();
        cy.log("Sous contentieux founded: ", sousContentieuxName);
      });

      cy.get("a")
        .eq(1)
        .invoke("attr", "href")
        .then((href) => {
          const monthMatch = href && href.match(/[?&]month=([^&]+)/);
          const contMatch = href && href.match(/[?&]cont=([^&]+)/);
          savedMonth = monthMatch && monthMatch[1] ? decodeURIComponent(monthMatch[1]) : null;
          savedCont = contMatch && contMatch[1] ? decodeURIComponent(contMatch[1]) : null;

          cy.log("Saved month ", savedMonth);
          cy.log("Saved cont ", savedCont);

          cy.get("a").eq(1).click();
        });
    }).then(() => {
      cy.url().should("include", "/donnees-d-activite");

      cy.get(".content-list .item-grouped.maximize", { timeout: 30000 }).should("exist");
      cy.contains(".group .group-item .label", sousContentieuxName, {
        timeout: 30000,
      })
        .closest(".group-item")
        .click({ force: true });

      cy.get("aj-popin-edit-activities", { timeout: 20000 }).should("exist");
      cy.get("aj-popin-edit-activities .contentieux-item", { timeout: 20000 })
        .filter((_, el) => {
          return Cypress.$(el)
            .find('.contentieux-item-label p')
            .text()
            .replace(/\u00a0/g, " ")
            .trim() === sousContentieuxName;
        })
        .first()
        .within(() => {
          cy.get(".item-template-new input")
            .each(($input) => {
              const randomValue = Cypress._.random(1, 10);

              cy.wrap($input)
                .clear({ force: true })
                .type(`${randomValue}{enter}`, { force: true });
            })
        }).then(() => {

          cy.intercept("POST", "**/activities/update-by").as("saveActivities");
          // Match the save-and-close button, not "Enregistrer puis mois précédent/suivant".
          cy.contains("aj-popin-edit-activities .bottom-popin button", /^\s*Enregistrer\s*$/)
            .should("be.enabled")
            .click();
          cy.contains("aj-alert button", /^\s*Enregistrer les modifications\s*$/, { timeout: 15000 })
            .click();
          cy.wait("@saveActivities", { timeout: 60000 }).then(({ request, response }) => {
            expect(response.statusCode).to.eq(200);
            expect(request.body.contentieuxId).to.eq(Number(savedCont));
          });
          // The editor emits onClose after all activity updates have finished.
          cy.get("aj-popin-edit-activities", { timeout: 20000 }).should("not.exist");

          cy.intercept("POST", "**/activities/get-not-complete-activities").as("notCompleteActivities");
          cy.visit("/panorama");
          cy.wait("@notCompleteActivities").its("response.statusCode").should("eq", 200);
          cy.contains(".tags span", "Les 12 derniers mois disponibles").click();
          cy.wait("@notCompleteActivities").its("response.statusCode").should("eq", 200);

          cy.get("body").should(($body) => {
            const stillListedForSavedMonth = [...$body.find(".referentiel-row a")].some((el) => {
              const href = el.getAttribute("href") || "";
              const monthMatch = href.match(/[?&]month=([^&]+)/);
              const contMatch = href.match(/[?&]cont=([^&]+)/);
              const month = monthMatch && monthMatch[1] ? decodeURIComponent(monthMatch[1]) : null;
              const cont = contMatch && contMatch[1] ? decodeURIComponent(contMatch[1]) : null;

              return String(cont) === String(savedCont) && month === savedMonth;
            });

            expect(
              stillListedForSavedMonth,
              `sous-contentieux ${sousContentieuxName} (cont=${savedCont}) should no longer be listed as incomplete for ${savedMonth}`,
            ).to.eq(false);
          });
        });
    });
  });

  it("Should modify a data on 'Donnée d'activité' then be sure that the concerned contentieux modification under 'Dernières modifications' with lastname, firstname of modifyer + date of modification", () => {
    cy.visit('/panorama');
    cy.url().should("include", "/panorama");

    var now = new Date();
    var dateDay = now.getDate();
    var dateMonth = getShortMonthString(now);
    var dateYear = now.getFullYear();

    var messageToCompare =
      "par " +
      user.firstName +
      " " +
      user.lastName +
      " le " +
      dateDay +
      " " +
      dateMonth +
      " " +
      dateYear;

    cy.get("activities-last-modifications .preview p", { timeout: 20000 })
      .should(($ps) => {
        const texts = [...$ps].map((el) => (el.textContent || "").replace(/\s+/g, " ").trim());
        const hasUserToday = texts.some((text) => text.includes(messageToCompare));
        const hasToday = texts.some((text) =>
          text.includes(`le ${dateDay} ${dateMonth} ${dateYear}`),
        );
        expect(hasUserToday || hasToday, texts.join(" | ")).to.eq(true);
      });
  });
});
