from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0060_game_stops')]

    operations = [
        migrations.AddField(model_name='tradinggame', name='look', field=models.JSONField(blank=True, default=dict)),
        migrations.AddField(model_name='tradinggame', name='restrict', field=models.JSONField(blank=True, default=dict)),
    ]
