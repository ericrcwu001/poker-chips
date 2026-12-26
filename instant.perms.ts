// Rows can be read or added only by someone who has the table code. Nothing can be edited or deleted.
export default {
  attrs: { allow: { create: 'false' } },
  $default: { allow: { $default: 'false' } },
  versions: {
    allow: {
      view: 'data.code == ruleParams.code',
      create: 'data.code == ruleParams.code',
      update: 'false',
      delete: 'false',
    },
  },
};
