module.exports = {
  up: async (queryInterface) => {
    // L'ancien extracteur couvrait les deux exports. On le renomme, puis on active
    // l'extracteur de ventilation pour tous les contentieux, sauf « partout »
    // (déjà inclus) et les codes « 100. » (ventilation inactive, y compris à l'import).
    await queryInterface.sequelize.query(`
      UPDATE "ContentieuxReferentiels"
      SET "visible_in" = array_replace("visible_in", 'extractor', 'extractor-activites')
      WHERE 'extractor' = ANY("visible_in");
    `)

    await queryInterface.sequelize.query(`
      UPDATE "ContentieuxReferentiels"
      SET "visible_in" = "visible_in" || ARRAY['extractor-ventilation']::character varying[]
      WHERE NOT ('everywhere' = ANY("visible_in"))
        AND NOT ('extractor-ventilation' = ANY("visible_in"))
        AND (code_import IS NULL OR code_import NOT LIKE '100.%');
    `)
  },
  down: async () => {},
}
