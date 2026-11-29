const noComments = {
  meta: {
    type: "suggestion",
    docs: { description: "Disallow all comments. Code and names should explain themselves." },
    messages: { comment: "Comments are not allowed in this repo." },
    schema: [],
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          context.report({ loc: comment.loc, messageId: "comment" });
        }
      },
    };
  },
};

export default {
  meta: { name: "weekends" },
  rules: { "no-comments": noComments },
};
