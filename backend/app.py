import os
import gradio as gr
import uvicorn
from app.main import app as fastapi_app

with gr.Blocks() as demo:
    gr.Markdown(
        "### SadaForm Governance API\n"
        "Backend is running. Interactive Swagger docs are available at `/docs`."
    )

# Mount Gradio at '/' for Hugging Face health checks while keeping all '/api/*' routes active
app = gr.mount_gradio_app(fastapi_app, demo, path="/")

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 7860))
    uvicorn.run(app, host="0.0.0.0", port=port)
