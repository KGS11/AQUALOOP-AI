"""Minimal starter Streamlit welcome page for AquaLoop AI."""

import sys
import streamlit as st

from config import APP_NAME, APP_SUBTITLE, BASE_DIR

st.set_page_config(
    page_title=APP_NAME,
    page_icon="💧",
    layout="wide",
)

st.title(f"💧 {APP_NAME}")
st.subheader(APP_SUBTITLE)
st.success("Development environment is set up and Streamlit is running.")

with st.expander("Environment Details", expanded=True):
    st.write(f"**Python Executable:** `{sys.executable}`")
    st.write(f"**Python Version:** `{sys.version.split()[0]}`")
    st.write(f"**Project Directory:** `{BASE_DIR}`")

st.info("Starter placeholder page ready. Build the full AquaLoop AI dashboard here when ready.")
