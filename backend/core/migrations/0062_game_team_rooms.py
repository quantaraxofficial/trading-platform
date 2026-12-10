from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0061_game_look_restrict')]
    operations = [migrations.AddField(model_name='tradinggame', name='team_rooms', field=models.JSONField(blank=True, default=dict))]
