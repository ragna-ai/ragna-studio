# Tools

Tools let an agent act, not only answer. Users turn them on per agent in the **Tools** section. An agent can only use the ticked tools. In a chat, each use shows as a step, and several steps in a row are grouped as "Used N tools".

## Available tools

| Tool                 | What the agent can do                                                                                                                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Think**            | Reason in a separate step before it answers. Useful for complex questions.                                                                                                                                                                  |
| **Memory**           | Save and recall notes across chats. See [Memory](/agents/memory).                                                                                                                                                                           |
| **Web Search**       | Find up-to-date information on the web. Returns Google's direct answer when it shows one, and the title, address, snippet and date of each result. The agent can search from a place, such as "Berlin, Germany", when results depend on it. |
| **Web Browser**      | Open a web page and read its content. Only secure `https://` addresses work. The agent reads the first 10,000 characters of a page and is told when a page was cut off.                                                                     |
| **Image Generation** | Create images from a text prompt. See [Images](/media/images).                                                                                                                                                                              |
| **Video Generation** | Create videos from a text prompt, optionally animating a generated image. See [Videos](/media/videos).                                                                                                                                      |
| **LinkedIn Draft**   | Write LinkedIn post drafts, with generated images attached. It never publishes. The user publishes it. See [Social posts](/integrations/social-posts).                                                                                      |
| **Documents**        | List, read, create and edit documents in the workspace. See [Documents](/content/documents).                                                                                                                                                |
| **Tasks**            | List, read, create, update and move tasks on the workspace board, add comments to them and read the text of their attachments. See [Tasks](/content/tasks).                                                                                 |
| **Datasets**         | Read and write structured data tables, such as task queues and plans. See [Datasets](/content/datasets).                                                                                                                                    |

Tools work inside the agent's workspace. The agent sees the documents, tasks and datasets of that workspace only. **Google Drive** is the exception: it uses the drive of the user the run belongs to.

## Options per tool

The list is grouped into **Built in** tools and **Connected apps**. While a tool is ticked, its options appear directly under it. For connected apps this is **Access**: **Read only** or **Read and write**.

An app that the user has not connected shows a warning icon after its name. Clicking it opens the connections page.

## Default dataset

Ticking **Datasets** shows a **Default dataset** picker under it. It sets the dataset the agent uses first. With **None**, the agent searches for the right dataset when it needs one.

## Knowledge search

Agents with many uploaded documents get a **Search Context** step automatically. Users don't tick it. See [Knowledge](/agents/knowledge).

## Image and video generation

While an agent generates an image or video, the chat shows "Generating image" or "Generating video" with the prompt. Results land in the [media library](/media/library).

On a self-hosted install, **Web Search** needs a search API key. **Web Browser** needs the browser
service. Image and video tools need a provider key. See [Optional
providers](/self-hosting/optional-providers).
