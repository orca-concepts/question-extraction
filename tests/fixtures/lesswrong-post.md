# Towards Monosemanticity: Decomposing Language Models With Dictionary Learning

*   By [Zac Hatfield-Dodds](/users/zac-hatfield-dodds)
*   2023-10-05 21:01:39Z
*   289 points
*   Curated
*   Tag: [Sparse Autoencoders (SAEs)](/w/sparse-autoencoders-saes)
*   Tag: [Interpretability (ML & AI)](/w/interpretability-ml-and-ai)
*   Tag: [Anthropic (org)](/w/anthropic-org)
*   Tag: [Superposition](/w/superposition)
*   Tag: [AI](/w/ai)
*   Frontpage
*   Comments: 22
*   Post URL (HTML): [/posts/TDqvQFks6TWutJEKu/towards-monosemanticity-decomposing-language-models-with](/posts/TDqvQFks6TWutJEKu/towards-monosemanticity-decomposing-language-models-with)
*   Post URL (Markdown): [/api/post/towards-monosemanticity-decomposing-language-models-with](/api/post/towards-monosemanticity-decomposing-language-models-with)
*   Comments URL (Markdown): [/api/post/towards-monosemanticity-decomposing-language-models-with/comments](/api/post/towards-monosemanticity-decomposing-language-models-with/comments)
*   Post URL (Markdown, compact): [/api/post/towards-monosemanticity-decomposing-language-models-with?compact=1](/api/post/towards-monosemanticity-decomposing-language-models-with?compact=1)

*Text of post based on [our blog post](https://www.anthropic.com/index/decomposing-language-models-into-understandable-components) as [a linkpost for the full paper](https://transformer-circuits.pub/2023/monosemantic-features/) which is considerably longer and more detailed.*

Neural networks are trained on data, not programmed to follow rules. We understand the math of the trained network exactly – each neuron in a neural network performs simple arithmetic – but we don't understand why those mathematical