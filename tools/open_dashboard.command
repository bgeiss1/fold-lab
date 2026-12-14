#!/usr/bin/env bash
# Started in Terminal by the "Fold Lab Dashboard" app. macOS does not let a homemade app read
# folders on the Desktop, but Terminal can, so the app hands the start-up to Terminal.
bash "$(dirname "$0")/open_dashboard.sh" && echo "Fold Lab dashboard is running. You can close this window."
